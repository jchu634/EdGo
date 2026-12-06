// Unified XmlNode -> Markdown serializer supporting both "reader" and "editor" targets.
// Merges inline run-coalescing, delimiter-collision avoidance, escaping, dynamic code
// fences, and spoiler line-wrapping into one implementation.

import { getCalloutSpec } from "@/src/lib/document/registries";
import {
  extractRawText,
  isNestedListOnlyItem,
  type RenderXmlContext,
  serializeXmlNode,
  type TextSegment,
  unwrapWrapperList,
  type XmlElementNode,
  type XmlNode,
} from "@/src/lib/document/xmlAst";

export type XmlToMarkdownTarget = "reader" | "editor";

export interface XmlToMarkdownOptions {
  readonly target: XmlToMarkdownTarget;
  readonly autoLinkContext?: RenderXmlContext;
}

const THREAD_REF_RE = /(^|[^A-Za-z0-9_/#])#([1-9]\d*)(?![A-Za-z0-9_])/g;
const EMAIL_RE =
  /(^|[\s([{<"\u201C,;:])([A-Za-z0-9](?:[A-Za-z0-9._%+-]*[A-Za-z0-9])?@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,})(?![A-Za-z0-9_-])/g;
const LINK_RE =
  /(^|[\s([{<"'`\u201C\u2018,;:]|[\u0080-\uFFFF])(https?:\/\/(?:(?!,https?:\/\/)[^\s<>"\u201C\u201D\u200B-\u200D\uFEFF\u00AD\u3000-\u303F\uFF01-\uFF0F\uFF1A-\uFF20\uFF3B-\uFF40\uFF5B-\uFF65])+)/gi;

const BLOCKED_LATEX_RE =
  /\\(?:def|gdef|edef|xdef|let|global|newcommand|renewcommand|newenvironment|renewenvironment)\*?(?![A-Za-z@])/;

const NO_SPACE_BEFORE_RE = /^[.,;:!?)\]}"'\u2019\u201D]/;
const NO_SPACE_AFTER_RE = /(?:^|[\s([{])["']$|[([{\u2018\u201C]$/;

const PASSTHROUGH_EDITOR_TAGS = new Set([
  "figure",
  "image",
  "file",
  "video",
  "web-snippet",
  "iframe",
  "table",
]);

const LIST_BLOCK_TAGS = new Set([
  "list",
  "paragraph",
  "p",
  "heading",
  "pre",
  "codeblock",
  "snippet",
  "image",
  "file",
  "video",
  "web-snippet",
  "spoiler",
  "callout",
  "blockquote",
  "figure",
  "table",
]);

function isWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9]/.test(ch));
}

function isValidHttpUrl(candidate: string): boolean {
  const match = /^https?:\/\/([^/?#]+)/i.exec(candidate);
  if (!match) return false;
  const authority = match[1];
  const atIndex = authority.lastIndexOf("@");
  const hostPort = atIndex >= 0 ? authority.slice(atIndex + 1) : authority;
  if (!hostPort) return false;
  if (hostPort.startsWith("[")) {
    return /^\[[0-9a-fA-F:.]+\](?::\d+)?$/.test(hostPort);
  }
  const colonIndex = hostPort.lastIndexOf(":");
  const host = colonIndex >= 0 ? hostPort.slice(0, colonIndex) : hostPort;
  const port = colonIndex >= 0 ? hostPort.slice(colonIndex + 1) : "";
  if (colonIndex >= 0 && !/^\d+$/.test(port)) return false;
  if (
    !host ||
    host.startsWith(".") ||
    host.endsWith(".") ||
    host.includes("..")
  ) {
    return false;
  }
  return !/[\s/?#\\:@[\]{}<>"'`]/.test(host);
}

function trimTrailingUrlPunctuation(raw: string): string {
  let url = raw;
  while (url.length > 0) {
    const last = url[url.length - 1];
    if (
      ".,;:!?'\"\u2019\u3002\uFF0C\u3001\u300D\u300F\u3011\u300B\u00BB\u2026\uFF09".includes(
        last,
      )
    ) {
      url = url.slice(0, -1);
      continue;
    }
    if (last === ")" || last === "]" || last === "}") {
      const open = last === ")" ? "(" : last === "]" ? "[" : "{";
      let opens = 0;
      let closes = 0;
      for (let i = 0; i < url.length; i++) {
        if (url[i] === open) opens++;
        else if (url[i] === last) closes++;
      }
      if (closes > opens) {
        url = url.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return url;
}

export function splitLinks(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(LINK_RE)) {
    const fullIndex = match.index ?? 0;
    const prefix = match[1];
    const url = trimTrailingUrlPunctuation(match[2]);
    if (!isValidHttpUrl(url)) continue;

    const urlIndex = fullIndex + prefix.length;
    if (urlIndex > lastIndex) {
      segments.push({ kind: "text", text: text.slice(lastIndex, urlIndex) });
    }

    segments.push({ kind: "link", text: url, url });
    lastIndex = urlIndex + url.length;
  }

  if (lastIndex < text.length) {
    segments.push({ kind: "text", text: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ kind: "text", text }];
}

export function splitEmails(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(EMAIL_RE)) {
    const fullIndex = match.index ?? 0;
    const prefix = match[1];
    const email = match[2];

    const emailIndex = fullIndex + prefix.length;
    if (emailIndex > lastIndex) {
      segments.push({ kind: "text", text: text.slice(lastIndex, emailIndex) });
    }

    segments.push({ kind: "email", text: email, email });
    lastIndex = emailIndex + email.length;
  }

  if (lastIndex < text.length) {
    segments.push({ kind: "text", text: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ kind: "text", text }];
}

function splitThreadRefs(text: string, maxThreadNumber: number): TextSegment[] {
  const segments: TextSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(THREAD_REF_RE)) {
    const fullIndex = match.index ?? 0;
    const prefix = match[1];
    const numStr = match[2];
    const threadNumber = Number(numStr);

    if (threadNumber < 1 || threadNumber > maxThreadNumber) continue;

    const hashIndex = fullIndex + prefix.length;
    if (hashIndex > lastIndex) {
      segments.push({ kind: "text", text: text.slice(lastIndex, hashIndex) });
    }

    const token = `#${numStr}`;
    segments.push({ kind: "thread-ref", text: token, threadNumber });
    lastIndex = hashIndex + token.length;
  }

  if (lastIndex < text.length) {
    segments.push({ kind: "text", text: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ kind: "text", text }];
}

function validateAndCleanLaTeX(input: unknown): string {
  if (typeof input !== "string") return "";
  const latex = input.slice(0, 5_000).trim();
  return BLOCKED_LATEX_RE.test(latex)
    ? "\\text{Invalid formatting detected.}"
    : latex;
}

/**
 * Prepares a validated LaTeX string for embedding inside `$$...$$` or `$...$`
 * in `react-native-enriched-markdown`. On Android, `MarkdownSegment.kt` reads
 * only `child.children.first().content` for `LatexMathDisplay`, so leading or
 * internal newlines would cause `enrmrkd` to emit a `LineBreak` (`""`) or split
 * the equation into multiple children, resulting in blank or truncated math.
 */
export function formatLatexForMarkdown(input: unknown): string {
  const cleaned = validateAndCleanLaTeX(input);
  if (!cleaned) return "";
  return cleaned.replace(/\s*\r?\n\s*/g, " ").trim();
}

function escapeReaderMarkdownText(text: string): string {
  return text.replace(/([\\`*_~|[\]<>$])/g, "\\$1");
}

const EDITOR_ESCAPABLE_AFTER_BACKSLASH = "\\*_`[]$<>~|#-+!=().";

/**
 * Escapes inline Markdown syntax in editor mode so literal punctuation
 * (`*`, `_`, `` ` ``, `` ``` ``, `~~`, `||`, `$`, `[label](url)`, `\*`)
 * survives XML -> Markdown -> XML round-trips without clobbering readable
 * identifiers like `snake_case`, `~50%`, or `a | b`.
 */
function escapeEditorMarkdownText(text: string): string {
  let out = "";
  const len = text.length;
  for (let i = 0; i < len; i++) {
    const ch = text[i];
    if (ch === "\\") {
      const next = text[i + 1];
      if (
        next === undefined ||
        EDITOR_ESCAPABLE_AFTER_BACKSLASH.includes(next)
      ) {
        out += "\\\\";
      } else {
        out += ch;
      }
      continue;
    }
    if (ch === "*" || ch === "`" || ch === "$") {
      out += `\\${ch}`;
      continue;
    }
    if (ch === "_") {
      const prev = text[i - 1];
      const next = text[i + 1];
      const isDouble = prev === "_" || next === "_";
      const isWordInternal = isWordChar(prev) && isWordChar(next);
      out += isDouble || !isWordInternal ? "\\_" : "_";
      continue;
    }
    if (ch === "~") {
      const isDouble = text[i - 1] === "~" || text[i + 1] === "~";
      out += isDouble ? "\\~" : "~";
      continue;
    }
    if (ch === "|") {
      const isDouble = text[i - 1] === "|" || text[i + 1] === "|";
      out += isDouble ? "\\|" : "|";
      continue;
    }
    if (ch === "[") {
      const closeBracket = text.indexOf("]", i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === "(") {
        out += "\\[";
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function formatMarkdownDestination(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (/[\s()<>]/.test(trimmed)) {
    return `<${trimmed.replace(/[<>]/g, (c) => encodeURIComponent(c))}>`;
  }
  return trimmed;
}

export function formatInlineCode(raw: string): string {
  const longestRun = (raw.match(/`+/g) ?? []).reduce(
    (max, run) => Math.max(max, run.length),
    0,
  );
  const fence = "`".repeat(longestRun + 1);
  const needsPad =
    raw.startsWith("`") ||
    raw.endsWith("`") ||
    (raw.startsWith(" ") && raw.endsWith(" ") && raw.trim().length > 0);
  return needsPad ? `${fence} ${raw} ${fence}` : `${fence}${raw}${fence}`;
}

export function formatCodeFence(code: string, infoString: string): string {
  const longestBackticks = (code.match(/`{3,}/g) ?? []).reduce(
    (max, run) => Math.max(max, run.length),
    2,
  );
  const fence = "`".repeat(longestBackticks + 1);
  return `${fence}${infoString}\n${code}\n${fence}`;
}

function formatPlainText(
  text: string,
  insideLink: boolean,
  options: XmlToMarkdownOptions,
): string {
  if (options.target === "editor") {
    return escapeEditorMarkdownText(text);
  }
  if (insideLink) {
    return escapeReaderMarkdownText(text);
  }

  const context = options.autoLinkContext;
  let segments: TextSegment[] = [{ kind: "text", text }];

  if (text.includes("://")) {
    segments = segments.flatMap((seg) =>
      seg.kind === "text" ? splitLinks(seg.text) : [seg],
    );
  }
  if (text.includes("@")) {
    segments = segments.flatMap((seg) =>
      seg.kind === "text" ? splitEmails(seg.text) : [seg],
    );
  }
  if (
    context?.courseId !== undefined &&
    context?.maxThreadNumber !== undefined &&
    text.includes("#")
  ) {
    const maxThreadNumber = context.maxThreadNumber;
    segments = segments.flatMap((seg) =>
      seg.kind === "text" ? splitThreadRefs(seg.text, maxThreadNumber) : [seg],
    );
  }

  return segments
    .map((seg) => {
      if (seg.kind === "link") {
        return `[${escapeReaderMarkdownText(seg.text)}](${formatMarkdownDestination(seg.url)})`;
      }
      if (seg.kind === "email") {
        return `[${escapeReaderMarkdownText(seg.text)}](mailto:${seg.email})`;
      }
      if (seg.kind === "thread-ref" && context?.courseId !== undefined) {
        return `[${escapeReaderMarkdownText(seg.text)}](edgo-thread://${context.courseId}/${seg.threadNumber})`;
      }
      return escapeReaderMarkdownText(seg.text);
    })
    .join("");
}

type InlineMarkKey = "underline" | "strikethrough" | "italic" | "bold";

interface InlineMarks {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
}

interface InlineRun {
  md: string;
  plain: string;
  marks: InlineMarks;
}

const EMPTY_MARKS: InlineMarks = {
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
};

const MARK_ORDER: readonly InlineMarkKey[] = [
  "underline",
  "strikethrough",
  "italic",
  "bold",
];

const MARK_DELIM: Record<InlineMarkKey, string> = {
  underline: "_",
  strikethrough: "~~",
  italic: "*",
  bold: "**",
};

function wrapInlineDelim(content: string, delim: string): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(content);
  if (!match?.[2]) return content;
  return `${match[1]}${delim}${match[2]}${delim}${match[3]}`;
}

function appendAvoidingDelimCollision(acc: string, next: string): string {
  if (!acc || !next) return acc + next;
  const last = acc[acc.length - 1];
  const first = next[0];
  // Separate adjacent disjoint emphasis spans sharing a delimiter character
  // with a Unicode hair space so CommonMark does not merge delimiter runs.
  if (
    (last === "*" && first === "*") ||
    (last === "_" && first === "_") ||
    (last === "~" && first === "~")
  ) {
    return `${acc}\u200A${next}`;
  }
  return acc + next;
}

function collectInlineRuns(
  node: XmlNode,
  marks: InlineMarks,
  insideLink: boolean,
  options: XmlToMarkdownOptions,
): InlineRun[] {
  if (node.type === "text") {
    if (!node.value) return [];
    return [
      {
        md: formatPlainText(node.value, insideLink, options),
        plain: node.value,
        marks,
      },
    ];
  }

  switch (node.tag) {
    case "bold":
    case "b":
      return node.children.flatMap((c) =>
        collectInlineRuns(c, { ...marks, bold: true }, insideLink, options),
      );
    case "italic":
    case "i":
      return node.children.flatMap((c) =>
        collectInlineRuns(c, { ...marks, italic: true }, insideLink, options),
      );
    case "underline":
    case "u":
      return node.children.flatMap((c) =>
        collectInlineRuns(
          c,
          { ...marks, underline: true },
          insideLink,
          options,
        ),
      );
    case "strikethrough":
    case "s":
    case "del":
      return node.children.flatMap((c) =>
        collectInlineRuns(
          c,
          { ...marks, strikethrough: true },
          insideLink,
          options,
        ),
      );
    case "code": {
      const raw = extractRawText(node.children, {
        breakAsNewline: options.target === "reader",
      });
      return raw ? [{ md: formatInlineCode(raw), plain: raw, marks }] : [];
    }
    case "link": {
      const href = (node.attrs.href ?? "").trim();
      const inner = renderInlineChildren(node.children, true, options);
      if (options.target === "editor") {
        const label = inner.md || href;
        const md = href ? `[${label}](${href})` : label;
        return md ? [{ md, plain: inner.plain || href, marks }] : [];
      }
      const label = inner.md || escapeReaderMarkdownText(href);
      if (href && label) {
        return [
          {
            md: `[${label}](${formatMarkdownDestination(href)})`,
            plain: inner.plain || href,
            marks,
          },
        ];
      }
      return inner.md ? [{ md: inner.md, plain: inner.plain, marks }] : [];
    }
    case "math": {
      const raw = extractRawText(node.children, {
        breakAsNewline: options.target === "reader",
      });
      const latex =
        options.target === "reader" ? formatLatexForMarkdown(raw) : raw.trim();
      return latex ? [{ md: `$${latex}$`, plain: latex, marks }] : [];
    }
    case "spoiler": {
      const inner = renderInlineChildren(node.children, insideLink, options);
      return inner.md
        ? [{ md: `||${inner.md}||`, plain: inner.plain, marks }]
        : [];
    }
    case "br":
    case "break":
      return [{ md: "\n", plain: "\n", marks: EMPTY_MARKS }];
    default: {
      if (
        options.target === "editor" &&
        PASSTHROUGH_EDITOR_TAGS.has(node.tag)
      ) {
        const serialized = serializeXmlNode(node);
        return [
          {
            md: `\n${serialized}\n`,
            plain: serialized,
            marks: EMPTY_MARKS,
          },
        ];
      }
      return node.children.flatMap((c) =>
        collectInlineRuns(c, marks, insideLink, options),
      );
    }
  }
}

function serializeInlineRuns(runs: readonly InlineRun[]): string {
  let out = "";
  let i = 0;

  while (i < runs.length) {
    const run = runs[i];
    // Pick the active mark on `run` that extends across the longest contiguous
    // span of runs so outer shared marks wrap once without delimiter collisions.
    let bestMark: InlineMarkKey | null = null;
    let bestEnd = i;

    for (const mark of MARK_ORDER) {
      if (!run.marks[mark]) continue;
      let end = i + 1;
      while (end < runs.length && runs[end].marks[mark]) {
        end += 1;
      }
      if (end > bestEnd) {
        bestEnd = end;
        bestMark = mark;
      }
    }

    if (!bestMark) {
      out = appendAvoidingDelimCollision(out, run.md);
      i += 1;
      continue;
    }

    const stripped = runs.slice(i, bestEnd).map((r) => ({
      ...r,
      marks: { ...r.marks, [bestMark]: false },
    }));
    const innerMd = serializeInlineRuns(stripped);
    const wrapped = wrapInlineDelim(innerMd, MARK_DELIM[bestMark]);
    out = appendAvoidingDelimCollision(out, wrapped);
    i = bestEnd;
  }

  return out;
}

function renderInlineChildren(
  nodes: readonly XmlNode[],
  insideLink: boolean,
  options: XmlToMarkdownOptions,
): { md: string; plain: string } {
  const rawRuns = nodes
    .flatMap((n) => collectInlineRuns(n, EMPTY_MARKS, insideLink, options))
    .filter((r) => r.md.length > 0);

  if (rawRuns.length === 0) {
    return { md: "", plain: "" };
  }

  if (options.target === "editor") {
    return {
      md: serializeInlineRuns(rawRuns),
      plain: rawRuns.map((r) => r.plain).join(""),
    };
  }

  const spacedRuns: InlineRun[] = [];
  let plainOut = "";

  for (const run of rawRuns) {
    if (
      spacedRuns.length > 0 &&
      plainOut.length > 0 &&
      run.plain.length > 0 &&
      run.plain !== "\n" &&
      !plainOut.endsWith("\n") &&
      !/\s$/.test(plainOut) &&
      !/^\s/.test(run.plain) &&
      !NO_SPACE_BEFORE_RE.test(run.plain) &&
      !NO_SPACE_AFTER_RE.test(plainOut)
    ) {
      const prev = spacedRuns[spacedRuns.length - 1];
      spacedRuns.push({
        md: " ",
        plain: " ",
        marks: {
          bold: prev.marks.bold && run.marks.bold,
          italic: prev.marks.italic && run.marks.italic,
          underline: prev.marks.underline && run.marks.underline,
          strikethrough: prev.marks.strikethrough && run.marks.strikethrough,
        },
      });
      plainOut += " ";
    }

    spacedRuns.push(run);
    plainOut += run.plain;
  }

  return {
    md: serializeInlineRuns(spacedRuns),
    plain: plainOut,
  };
}

function renderReaderListToMarkdown(
  node: XmlElementNode,
  depth: number,
  options: XmlToMarkdownOptions,
): string {
  const wrapper = unwrapWrapperList(node);
  if (wrapper) {
    return renderReaderListToMarkdown(wrapper, depth, options);
  }

  const ordered = node.attrs.style === "number";
  const indent = "  ".repeat(depth);
  let idx = 0;
  const lines: string[] = [];

  for (const child of node.children) {
    if (
      child.type !== "element" ||
      (child.tag !== "list-item" && child.tag !== "li")
    ) {
      continue;
    }

    if (isNestedListOnlyItem(child)) {
      for (const nested of child.children) {
        if (nested.type === "element" && nested.tag === "list") {
          const nestedMd = renderReaderListToMarkdown(
            nested,
            depth + 1,
            options,
          );
          if (nestedMd) lines.push(nestedMd);
        }
      }
      continue;
    }

    idx += 1;
    const marker = ordered ? `${idx}. ` : "- ";
    const firstParts: string[] = [];
    const nestedLines: string[] = [];

    for (const itemChild of child.children) {
      if (itemChild.type === "element" && itemChild.tag === "list") {
        const nestedMd = renderReaderListToMarkdown(
          itemChild,
          depth + 1,
          options,
        );
        if (nestedMd) nestedLines.push(nestedMd);
      } else if (
        itemChild.type === "element" &&
        (itemChild.tag === "paragraph" || itemChild.tag === "p")
      ) {
        const inline = renderInlineChildren(
          itemChild.children,
          false,
          options,
        ).md.trim();
        if (inline) firstParts.push(inline);
      } else if (
        itemChild.type === "element" &&
        LIST_BLOCK_TAGS.has(itemChild.tag)
      ) {
        const blk = renderBlockNode(itemChild, options);
        if (blk) firstParts.push(blk);
      } else {
        const inline = renderInlineChildren(
          [itemChild],
          false,
          options,
        ).md.trim();
        if (inline) firstParts.push(inline);
      }
    }

    const headText = firstParts.join("\n").trim();
    if (headText) {
      lines.push(
        `${indent}${marker}${headText.replace(/\n/g, `\n${indent}  `)}`,
      );
    } else if (nestedLines.length === 0) {
      lines.push(`${indent}${marker}`);
    }
    lines.push(...nestedLines);
  }

  return lines.join("\n");
}

function renderEditorListToMarkdown(
  node: XmlElementNode,
  options: XmlToMarkdownOptions,
): string {
  const ordered = node.attrs.style === "number";
  let idx = 0;
  const lines: string[] = [];
  for (const child of node.children) {
    if (
      child.type === "element" &&
      (child.tag === "list-item" || child.tag === "li")
    ) {
      idx += 1;
      const prefix = ordered ? `${idx}. ` : "- ";
      const itemBlocks = child.children
        .map((c) => renderBlockNode(c, options))
        .filter((s) => s.length > 0);
      const itemText = itemBlocks.join("\n").trim();
      if (itemText.length > 0) {
        lines.push(`${prefix}${itemText}`);
      }
    }
  }
  return lines.join("\n");
}

function renderTableToMarkdown(
  node: XmlElementNode,
  options: XmlToMarkdownOptions,
): string {
  const rows: string[][] = [];

  const collectRows = (el: XmlElementNode) => {
    for (const child of el.children) {
      if (child.type !== "element") continue;
      if (child.tag === "tr") {
        const cells: string[] = [];
        for (const cell of child.children) {
          if (
            cell.type === "element" &&
            (cell.tag === "td" || cell.tag === "th")
          ) {
            const text = renderInlineChildren(cell.children, false, options)
              .md.replace(/\n/g, " ")
              .replace(/\|/g, "\\|")
              .trim();
            cells.push(text || " ");
          }
        }
        if (cells.length > 0) rows.push(cells);
      } else if (
        child.tag === "thead" ||
        child.tag === "tbody" ||
        child.tag === "tfoot"
      ) {
        collectRows(child);
      }
    }
  };

  collectRows(node);
  if (rows.length === 0) return "";

  const colCount = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const padRow = (r: string[]) => {
    const padded = [...r];
    while (padded.length < colCount) padded.push(" ");
    return `| ${padded.join(" | ")} |`;
  };

  const header = padRow(rows[0]);
  const separator = `| ${Array(colCount).fill("---").join(" | ")} |`;
  const body = rows.slice(1).map(padRow);

  return [header, separator, ...body].join("\n");
}

function renderReaderMediaBlock(node: XmlElementNode): string {
  switch (node.tag) {
    case "image": {
      const src = (node.attrs.src ?? "").trim();
      if (!src) return "";
      const w = Number(node.attrs.width);
      const h = Number(node.attrs.height);
      const title =
        Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0
          ? ` "ed-img:${w}x${h}"`
          : ' "ed-img"';
      return `![](${formatMarkdownDestination(src)}${title})`;
    }
    case "file": {
      const url = (node.attrs.url ?? "").trim();
      const filename = (node.attrs.filename ?? "Attachment").trim();
      if (!url) return "";
      return `[${escapeReaderMarkdownText(filename)}](${formatMarkdownDestination(url)})`;
    }
    case "video": {
      const src = (node.attrs.src ?? "").trim();
      if (!src) return "";
      return `[Video](${formatMarkdownDestination(src)})`;
    }
    default:
      return "";
  }
}

function wrapMarkdownLineAsSpoiler(
  line: string,
  target: XmlToMarkdownTarget,
): string {
  const trimmed = line.trim();
  if (!trimmed) return "";
  if (
    trimmed.startsWith("$$") ||
    trimmed.startsWith("![") ||
    /^\|\s*---/.test(trimmed) ||
    /^>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.test(trimmed) ||
    (target === "editor" &&
      /^<(?:figure|image|file|video|web-snippet|iframe|table)\b/i.test(trimmed))
  ) {
    return line;
  }
  const headingMatch = /^(#{1,6}\s+)(.+)$/.exec(line);
  if (headingMatch) {
    return `${headingMatch[1]}||${headingMatch[2]}||`;
  }
  const quoteMatch = /^((?:>\s*)+)(.+)$/.exec(line);
  if (quoteMatch) {
    return `${quoteMatch[1]}||${quoteMatch[2]}||`;
  }
  const listMatch = /^(\s*(?:[-*+]|\d+\.)\s+)(.+)$/.exec(line);
  if (listMatch) {
    return `${listMatch[1]}||${listMatch[2]}||`;
  }
  return `||${line}||`;
}

function wrapSpoilerBlockLines(
  text: string,
  target: XmlToMarkdownTarget,
): string {
  let openFenceLen: number | null = null;
  return text
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (openFenceLen === null) {
        const openMatch = /^(`{3,})/.exec(trimmed);
        if (openMatch) {
          openFenceLen = openMatch[1].length;
          return line;
        }
      } else {
        if (trimmed.length >= openFenceLen && /^`+$/.test(trimmed)) {
          openFenceLen = null;
        }
        return line;
      }
      if (trimmed.length === 0) return line;
      return wrapMarkdownLineAsSpoiler(line, target);
    })
    .join("\n");
}

function renderBlockNode(node: XmlNode, options: XmlToMarkdownOptions): string {
  if (node.type === "text") {
    const trimmed = node.value.trim();
    return trimmed ? formatPlainText(trimmed, false, options) : "";
  }

  if (options.target === "editor" && PASSTHROUGH_EDITOR_TAGS.has(node.tag)) {
    return serializeXmlNode(node);
  }

  switch (node.tag) {
    case "document": {
      return node.children
        .map((c) => renderBlockNode(c, options))
        .filter((s) => s.length > 0)
        .join("\n\n");
    }
    case "figure": {
      return node.children
        .map((c) => renderBlockNode(c, options))
        .filter((s) => s.length > 0)
        .join("\n\n");
    }
    case "image":
    case "file":
    case "video":
    case "web-snippet": {
      return renderReaderMediaBlock(node);
    }
    case "paragraph":
    case "p": {
      if (options.target === "reader") {
        const hasMedia = node.children.some(
          (c) =>
            c.type === "element" &&
            (c.tag === "image" ||
              c.tag === "figure" ||
              c.tag === "file" ||
              c.tag === "video" ||
              c.tag === "web-snippet"),
        );
        if (hasMedia) {
          const parts: string[] = [];
          let inlineBuf: XmlNode[] = [];
          const flush = () => {
            if (inlineBuf.length === 0) return;
            const md = renderInlineChildren(
              inlineBuf,
              false,
              options,
            ).md.trim();
            if (md) parts.push(md);
            inlineBuf = [];
          };
          for (const child of node.children) {
            if (
              child.type === "element" &&
              (child.tag === "image" ||
                child.tag === "figure" ||
                child.tag === "file" ||
                child.tag === "video" ||
                child.tag === "web-snippet")
            ) {
              flush();
              const mediaMd = renderBlockNode(child, options);
              if (mediaMd) parts.push(mediaMd);
            } else {
              inlineBuf.push(child);
            }
          }
          flush();
          return parts.join("\n\n");
        }
      }
      return renderInlineChildren(node.children, false, options).md;
    }
    case "heading": {
      const level = Math.min(
        Math.max(Number(node.attrs.level ?? node.attrs.number) || 1, 1),
        4,
      );
      const text = renderInlineChildren(
        node.children,
        false,
        options,
      ).md.trim();
      return text ? `${"#".repeat(level)} ${text}` : "";
    }
    case "pre":
    case "codeblock": {
      const code = extractRawText(node.children, {
        breakAsNewline: options.target === "reader",
      });
      return formatCodeFence(code, "");
    }
    case "snippet": {
      const fileNode = node.children.find(
        (c): c is XmlElementNode =>
          c.type === "element" && c.tag === "snippet-file",
      );
      const code = extractRawText((fileNode ?? node).children, {
        breakAsNewline: options.target === "reader",
      });
      const lang = (node.attrs.language ?? "").trim();
      const flags =
        (node.attrs.runnable === "true" ? "r" : "") +
        (node.attrs["line-numbers"] === "true" ? "l" : "");
      const info = flags ? `${lang || "txt"}~${flags}` : lang;
      return formatCodeFence(code, info);
    }
    case "list": {
      return options.target === "reader"
        ? renderReaderListToMarkdown(node, 0, options)
        : renderEditorListToMarkdown(node, options);
    }
    case "blockquote": {
      const hasBlock = node.children.some(
        (c) => c.type === "element" && LIST_BLOCK_TAGS.has(c.tag),
      );
      const body = hasBlock
        ? node.children
            .map((c) => renderBlockNode(c, options))
            .filter(Boolean)
            .join("\n\n")
        : renderInlineChildren(node.children, false, options).md.trim();
      if (!body) return "";
      return body
        .split("\n")
        .map((l) => (l.length > 0 ? `> ${l}` : ">"))
        .join("\n");
    }
    case "callout": {
      const admonition = getCalloutSpec(node.attrs.type).admonition;
      const hasBlock = node.children.some(
        (c) => c.type === "element" && LIST_BLOCK_TAGS.has(c.tag),
      );
      const body = hasBlock
        ? node.children
            .map((c) => renderBlockNode(c, options))
            .filter(Boolean)
            .join("\n\n")
        : renderInlineChildren(node.children, false, options).md.trim();
      const quoted = body
        .split("\n")
        .map((l) => (l.length > 0 ? `> ${l}` : ">"))
        .join("\n");
      return `> [!${admonition}]\n${quoted}`;
    }
    case "spoiler": {
      const inner = node.children
        .map((c) => renderBlockNode(c, options))
        .filter(Boolean)
        .join("\n\n");
      const text =
        inner || renderInlineChildren(node.children, false, options).md.trim();
      if (!text) return "";
      return wrapSpoilerBlockLines(text, options.target);
    }
    case "math": {
      const raw = extractRawText(node.children, {
        breakAsNewline: options.target === "reader",
      });
      if (options.target === "reader") {
        const latex = formatLatexForMarkdown(raw);
        return latex ? `$$${latex}$$` : "";
      }
      const latex = raw.trim();
      if (!latex) return "";
      return latex.includes("\n") ? `$$\n${latex}\n$$` : `$$${latex}$$`;
    }
    case "table": {
      return renderTableToMarkdown(node, options);
    }
    default: {
      const md = renderInlineChildren([node], false, options).md;
      return options.target === "editor" ? md.trim() : md;
    }
  }
}

export function xmlToMarkdown(
  node: XmlNode,
  options: XmlToMarkdownOptions,
): string {
  return renderBlockNode(node, options);
}

export function edXmlNodeToReaderMarkdown(
  node: XmlNode,
  context?: RenderXmlContext,
): string {
  return xmlToMarkdown(node, { target: "reader", autoLinkContext: context });
}

export function parseCodeFenceInfo(rawLang: string): {
  lang?: string;
  runnable: boolean;
  lineNumbers: boolean;
} {
  const trimmed = rawLang.trim();
  if (!trimmed) {
    return { lang: undefined, runnable: false, lineNumbers: false };
  }
  const tildeIdx = trimmed.lastIndexOf("~");
  if (tildeIdx === -1) {
    return { lang: trimmed, runnable: false, lineNumbers: false };
  }
  const lang = trimmed.slice(0, tildeIdx).trim() || undefined;
  const flags = trimmed.slice(tildeIdx + 1);
  return {
    lang,
    runnable: flags.includes("r"),
    lineNumbers: flags.includes("l"),
  };
}

export function parseImageTitleAspectRatio(title: string): number {
  const match = /^ed-img:(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(title.trim());
  if (!match) return 1;
  const ratio = Number(match[1]) / Number(match[2]);
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}

export function parseThreadRefUrl(
  url: string,
): { courseId: number; threadNumber: number } | null {
  const match = /^edgo-thread:\/\/(\d+)\/(\d+)$/.exec(url.trim());
  if (!match) return null;
  const courseId = Number(match[1]);
  const threadNumber = Number(match[2]);
  if (!Number.isFinite(courseId) || !Number.isFinite(threadNumber)) return null;
  return { courseId, threadNumber };
}
