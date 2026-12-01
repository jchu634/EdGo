import type {
  RenderXmlContext,
  TextSegment,
  XmlElementNode,
  XmlNode,
} from "@/src/lib/renderXML";

const THREAD_REF_RE = /(^|[^A-Za-z0-9_/#])#([1-9]\d*)(?![A-Za-z0-9_])/g;
const EMAIL_RE =
  /(^|[\s([{<"\u201C,;:])([A-Za-z0-9](?:[A-Za-z0-9._%+-]*[A-Za-z0-9])?@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,})(?![A-Za-z0-9_-])/g;
const LINK_RE =
  /(^|[\s([{<"'`\u201C\u2018,;:]|[\u0080-\uFFFF])(https?:\/\/(?:(?!,https?:\/\/)[^\s<>"\u201C\u201D\u200B-\u200D\uFEFF\u00AD\u3000-\u303F\uFF01-\uFF0F\uFF1A-\uFF20\uFF3B-\uFF40\uFF5B-\uFF65])+)/gi;

const BLOCKED_LATEX_RE =
  /\\(?:def|gdef|edef|xdef|let|global|newcommand|renewcommand|newenvironment|renewenvironment)\*?(?![A-Za-z@])/;

const NO_SPACE_BEFORE_RE = /^[.,;:!?)\]}"'\u2019\u201D]/;
const NO_SPACE_AFTER_RE = /(?:^|[\s([{])["']$|[([{\u2018\u201C]$/;

const CALLOUT_TO_ADMONITION: Record<string, string> = {
  info: "NOTE",
  warning: "WARNING",
  success: "TIP",
  error: "CAUTION",
};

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

export function splitThreadRefs(
  text: string,
  maxThreadNumber: number,
): TextSegment[] {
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

export function validateAndCleanLaTeX(input: unknown): string {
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

function escapeMarkdownText(text: string): string {
  return text.replace(/([\\`*_~|[\]<>$])/g, "\\$1");
}

function formatMarkdownDestination(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (/[\s()<>]/.test(trimmed)) {
    return `<${trimmed.replace(/[<>]/g, (c) => encodeURIComponent(c))}>`;
  }
  return trimmed;
}

function formatInlineCode(raw: string): string {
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

function formatCodeFence(code: string, infoString: string): string {
  const longestBackticks = (code.match(/`{3,}/g) ?? []).reduce(
    (max, run) => Math.max(max, run.length),
    2,
  );
  const fence = "`".repeat(longestBackticks + 1);
  return `${fence}${infoString}\n${code}\n${fence}`;
}

function extractRawText(nodes: readonly XmlNode[]): string {
  let out = "";
  for (const n of nodes) {
    if (n.type === "text") {
      out += n.value;
    } else if (n.tag === "br" || n.tag === "break") {
      out += "\n";
    } else {
      out += extractRawText(n.children);
    }
  }
  return out;
}

function formatPlainTextWithAutoLinks(
  text: string,
  insideLink: boolean,
  context?: RenderXmlContext,
): string {
  if (insideLink) {
    return escapeMarkdownText(text);
  }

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
        return `[${escapeMarkdownText(seg.text)}](${formatMarkdownDestination(seg.url)})`;
      }
      if (seg.kind === "email") {
        return `[${escapeMarkdownText(seg.text)}](mailto:${seg.email})`;
      }
      if (seg.kind === "thread-ref" && context?.courseId !== undefined) {
        return `[${escapeMarkdownText(seg.text)}](edgo-thread://${context.courseId}/${seg.threadNumber})`;
      }
      return escapeMarkdownText(seg.text);
    })
    .join("");
}

function renderInlineChunk(
  node: XmlNode,
  insideLink: boolean,
  context?: RenderXmlContext,
): { md: string; plain: string } {
  if (node.type === "text") {
    return {
      md: formatPlainTextWithAutoLinks(node.value, insideLink, context),
      plain: node.value,
    };
  }

  switch (node.tag) {
    case "bold":
    case "b": {
      const inner = renderInlineChildren(node.children, insideLink, context);
      return inner.md
        ? { md: `**${inner.md}**`, plain: inner.plain }
        : { md: "", plain: "" };
    }
    case "italic":
    case "i": {
      const inner = renderInlineChildren(node.children, insideLink, context);
      return inner.md
        ? { md: `*${inner.md}*`, plain: inner.plain }
        : { md: "", plain: "" };
    }
    case "underline":
    case "u": {
      const inner = renderInlineChildren(node.children, insideLink, context);
      return inner.md
        ? { md: `_${inner.md}_`, plain: inner.plain }
        : { md: "", plain: "" };
    }
    case "strikethrough":
    case "s":
    case "del": {
      const inner = renderInlineChildren(node.children, insideLink, context);
      return inner.md
        ? { md: `~~${inner.md}~~`, plain: inner.plain }
        : { md: "", plain: "" };
    }
    case "code": {
      const raw = extractRawText(node.children);
      return raw
        ? { md: formatInlineCode(raw), plain: raw }
        : { md: "", plain: "" };
    }
    case "link": {
      const href = (node.attrs.href ?? "").trim();
      const inner = renderInlineChildren(node.children, true, context);
      const label = inner.md || escapeMarkdownText(href);
      if (href && label) {
        return {
          md: `[${label}](${formatMarkdownDestination(href)})`,
          plain: inner.plain || href,
        };
      }
      return inner;
    }
    case "math": {
      const latex = formatLatexForMarkdown(extractRawText(node.children));
      return latex ? { md: `$${latex}$`, plain: latex } : { md: "", plain: "" };
    }
    case "spoiler": {
      const inner = renderInlineChildren(node.children, insideLink, context);
      return inner.md
        ? { md: `||${inner.md}||`, plain: inner.plain }
        : { md: "", plain: "" };
    }
    case "br":
    case "break": {
      return { md: "\n", plain: "\n" };
    }
    default: {
      return renderInlineChildren(node.children, insideLink, context);
    }
  }
}

function renderInlineChildren(
  nodes: readonly XmlNode[],
  insideLink: boolean,
  context?: RenderXmlContext,
): { md: string; plain: string } {
  let mdOut = "";
  let plainOut = "";

  for (const node of nodes) {
    const chunk = renderInlineChunk(node, insideLink, context);
    if (!chunk.md) continue;

    if (
      plainOut.length > 0 &&
      chunk.plain.length > 0 &&
      chunk.plain !== "\n" &&
      !plainOut.endsWith("\n") &&
      !/\s$/.test(plainOut) &&
      !/^\s/.test(chunk.plain) &&
      !NO_SPACE_BEFORE_RE.test(chunk.plain) &&
      !NO_SPACE_AFTER_RE.test(plainOut)
    ) {
      mdOut += " ";
      plainOut += " ";
    }

    mdOut += chunk.md;
    plainOut += chunk.plain;
  }

  return { md: mdOut, plain: plainOut };
}

function unwrapWrapperList(node: XmlElementNode): XmlElementNode | null {
  const items = node.children.filter(
    (c): c is XmlElementNode =>
      c.type === "element" && (c.tag === "li" || c.tag === "list-item"),
  );
  if (items.length !== 1) return null;
  const item = items[0];

  const innerLists = item.children.filter(
    (c): c is XmlElementNode => c.type === "element" && c.tag === "list",
  );
  if (innerLists.length !== 1) return null;

  const hasOtherContent = item.children.some((c) => {
    if (c.type === "text") return c.value.trim().length > 0;
    if (c.type === "element") return c.tag !== "list";
    return false;
  });
  if (hasOtherContent) return null;

  return innerLists[0];
}

function isNestedListOnlyItem(item: XmlElementNode): boolean {
  const nonEmptyChildren = item.children.filter(
    (c) => c.type !== "text" || c.value.trim().length > 0,
  );
  return (
    nonEmptyChildren.length > 0 &&
    nonEmptyChildren.every((c) => c.type === "element" && c.tag === "list")
  );
}

function renderListToMarkdown(
  node: XmlElementNode,
  depth: number,
  context?: RenderXmlContext,
): string {
  const wrapper = unwrapWrapperList(node);
  if (wrapper) {
    return renderListToMarkdown(wrapper, depth, context);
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
          const nestedMd = renderListToMarkdown(nested, depth + 1, context);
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
        const nestedMd = renderListToMarkdown(itemChild, depth + 1, context);
        if (nestedMd) nestedLines.push(nestedMd);
      } else if (
        itemChild.type === "element" &&
        (itemChild.tag === "paragraph" || itemChild.tag === "p")
      ) {
        const inline = renderInlineChildren(
          itemChild.children,
          false,
          context,
        ).md.trim();
        if (inline) firstParts.push(inline);
      } else if (
        itemChild.type === "element" &&
        LIST_BLOCK_TAGS.has(itemChild.tag)
      ) {
        const blk = renderBlockNodeToReaderMarkdown(itemChild, context);
        if (blk) firstParts.push(blk);
      } else {
        const inline = renderInlineChunk(itemChild, false, context).md.trim();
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

function renderTableToMarkdown(
  node: XmlElementNode,
  context?: RenderXmlContext,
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
            const text = renderInlineChildren(cell.children, false, context)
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

function renderMediaBlockToMarkdown(node: XmlElementNode): string {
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
      return `[${escapeMarkdownText(filename)}](${formatMarkdownDestination(url)} "ed-file")`;
    }
    case "video": {
      const src = (node.attrs.src ?? "").trim();
      if (!src) return "";
      const w = Number(node.attrs.width);
      const h = Number(node.attrs.height);
      const title =
        Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0
          ? ` "ed-video:${w}x${h}"`
          : ' "ed-video"';
      return `[Video](${formatMarkdownDestination(src)}${title})`;
    }
    case "web-snippet": {
      return '[Web snippet](https://edstem.org "ed-web-snippet")';
    }
    default:
      return "";
  }
}

function renderBlockNodeToReaderMarkdown(
  node: XmlNode,
  context?: RenderXmlContext,
): string {
  if (node.type === "text") {
    const trimmed = node.value.trim();
    return trimmed ? formatPlainTextWithAutoLinks(trimmed, false, context) : "";
  }

  switch (node.tag) {
    case "document": {
      return node.children
        .map((c) => renderBlockNodeToReaderMarkdown(c, context))
        .filter((s) => s.length > 0)
        .join("\n\n");
    }
    case "figure": {
      return node.children
        .map((c) => renderBlockNodeToReaderMarkdown(c, context))
        .filter((s) => s.length > 0)
        .join("\n\n");
    }
    case "image":
    case "file":
    case "video":
    case "web-snippet": {
      return renderMediaBlockToMarkdown(node);
    }
    case "paragraph":
    case "p": {
      // Split out block-level media if nested inside a paragraph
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
          const md = renderInlineChildren(inlineBuf, false, context).md.trim();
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
            const mediaMd = renderBlockNodeToReaderMarkdown(child, context);
            if (mediaMd) parts.push(mediaMd);
          } else {
            inlineBuf.push(child);
          }
        }
        flush();
        return parts.join("\n\n");
      }
      return renderInlineChildren(node.children, false, context).md;
    }
    case "heading": {
      const level = Math.min(
        Math.max(Number(node.attrs.level ?? node.attrs.number) || 1, 1),
        4,
      );
      const text = renderInlineChildren(
        node.children,
        false,
        context,
      ).md.trim();
      return text ? `${"#".repeat(level)} ${text}` : "";
    }
    case "pre":
    case "codeblock": {
      return formatCodeFence(extractRawText(node.children), "");
    }
    case "snippet": {
      const fileNode = node.children.find(
        (c): c is XmlElementNode =>
          c.type === "element" && c.tag === "snippet-file",
      );
      const code = extractRawText((fileNode ?? node).children);
      const lang = (node.attrs.language ?? "").trim();
      const flags =
        (node.attrs.runnable === "true" ? "r" : "") +
        (node.attrs["line-numbers"] === "true" ? "l" : "");
      const info = flags ? `${lang || "txt"}~${flags}` : lang;
      return formatCodeFence(code, info);
    }
    case "list": {
      return renderListToMarkdown(node, 0, context);
    }
    case "blockquote": {
      const hasBlock = node.children.some(
        (c) => c.type === "element" && LIST_BLOCK_TAGS.has(c.tag),
      );
      const body = hasBlock
        ? node.children
            .map((c) => renderBlockNodeToReaderMarkdown(c, context))
            .filter(Boolean)
            .join("\n\n")
        : renderInlineChildren(node.children, false, context).md.trim();
      if (!body) return "";
      return body
        .split("\n")
        .map((l) => (l.length > 0 ? `> ${l}` : ">"))
        .join("\n");
    }
    case "callout": {
      const admonition =
        CALLOUT_TO_ADMONITION[(node.attrs.type ?? "info").toLowerCase()] ??
        "NOTE";
      const hasBlock = node.children.some(
        (c) => c.type === "element" && LIST_BLOCK_TAGS.has(c.tag),
      );
      const body = hasBlock
        ? node.children
            .map((c) => renderBlockNodeToReaderMarkdown(c, context))
            .filter(Boolean)
            .join("\n\n")
        : renderInlineChildren(node.children, false, context).md.trim();
      const quoted = body
        .split("\n")
        .map((l) => (l.length > 0 ? `> ${l}` : ">"))
        .join("\n");
      return `> [!${admonition}]\n${quoted}`;
    }
    case "spoiler": {
      const inner = node.children
        .map((c) => renderBlockNodeToReaderMarkdown(c, context))
        .filter(Boolean)
        .join("\n\n");
      if (!inner) return "";
      let inCodeFence = false;
      return inner
        .split("\n")
        .map((line) => {
          const trimmed = line.trim();
          if (trimmed.startsWith("```")) {
            inCodeFence = !inCodeFence;
            return line;
          }
          if (inCodeFence || trimmed.length === 0) return line;
          return wrapMarkdownLineAsSpoiler(line);
        })
        .join("\n");
    }
    case "math": {
      const latex = formatLatexForMarkdown(extractRawText(node.children));
      return latex ? `$$${latex}$$` : "";
    }
    case "table": {
      return renderTableToMarkdown(node, context);
    }
    default: {
      return renderInlineChunk(node, false, context).md;
    }
  }
}

function wrapMarkdownLineAsSpoiler(line: string): string {
  const trimmed = line.trim();
  if (!trimmed) return "";
  // Leave display math, standalone images, table separators, and admonition headers unwrapped
  if (
    trimmed.startsWith("$$") ||
    trimmed.startsWith("![") ||
    /^\|\s*---/.test(trimmed) ||
    /^>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.test(trimmed)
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

export type ReaderDocumentChunk =
  | { kind: "markdown"; key: string; node: XmlNode }
  | { kind: "spoiler"; key: string; node: XmlElementNode }
  | { kind: "callout"; key: string; node: XmlElementNode };

function flattenDocumentChildren(nodes: readonly XmlNode[]): XmlNode[] {
  const out: XmlNode[] = [];
  for (const child of nodes) {
    if (
      child.type !== "text" &&
      (child.type === "document" || child.tag === "document")
    ) {
      out.push(...flattenDocumentChildren(child.children));
    } else {
      out.push(child);
    }
  }
  return out;
}

/**
 * Splits a `<document>` (or direct `<spoiler>` / `<callout>`) around block-level
 * `<spoiler>` and `<callout>` containers so the reader can wrap them in EdGo's
 * native `<SpoilerText>` blur container and EdGo's styled callout card while
 * rendering their inner content with `EnrichedMarkdownText`.
 * Flattens nested `<document>` wrappers (such as `react-native-turboxml`'s outer
 * `{ type: "document", children: [{ type: "element", tag: "document", ... }] }`).
 * Documents without `<spoiler>` or `<callout>` children return a single-element
 * array directly.
 */
export function splitDocumentAroundSpoilers(
  node: XmlNode,
): ReaderDocumentChunk[] {
  if (node.type === "element" && node.tag === "spoiler") {
    return [{ kind: "spoiler", key: "spoiler-root", node }];
  }
  if (node.type === "element" && node.tag === "callout") {
    return [{ kind: "callout", key: "callout-root", node }];
  }
  if (
    node.type === "text" ||
    (node.type !== "document" && node.tag !== "document")
  ) {
    return [{ kind: "markdown", key: "md-root", node }];
  }

  const children = flattenDocumentChildren(node.children);
  const hasSpecialContainer = children.some(
    (child) =>
      child.type === "element" &&
      (child.tag === "spoiler" || child.tag === "callout"),
  );
  if (!hasSpecialContainer) {
    return [{ kind: "markdown", key: "md-root", node }];
  }

  const chunks: ReaderDocumentChunk[] = [];
  let buffer: XmlNode[] = [];

  const flush = () => {
    if (buffer.length === 0) return;
    chunks.push({
      kind: "markdown",
      key: `md-${chunks.length}`,
      node: {
        type: "document",
        tag: "document",
        attrs: {},
        children: buffer,
        selfClosing: false,
      },
    });
    buffer = [];
  };

  for (const child of children) {
    if (child.type === "element" && child.tag === "spoiler") {
      flush();
      chunks.push({
        kind: "spoiler",
        key: `spoiler-${chunks.length}`,
        node: child,
      });
    } else if (child.type === "element" && child.tag === "callout") {
      flush();
      chunks.push({
        kind: "callout",
        key: `callout-${chunks.length}`,
        node: child,
      });
    } else {
      buffer.push(child);
    }
  }
  flush();

  return chunks;
}

export function wrapContainerChildren(children: XmlNode[]): XmlElementNode {
  const hasBlock = children.some(
    (c) =>
      c.type === "element" &&
      (LIST_BLOCK_TAGS.has(c.tag) || c.tag === "math" || c.tag === "document"),
  );
  if (hasBlock) {
    return {
      type: "document",
      tag: "document",
      attrs: {},
      children,
      selfClosing: false,
    };
  }
  return {
    type: "element",
    tag: "paragraph",
    attrs: {},
    children,
    selfClosing: false,
  };
}

export function edXmlNodeToReaderMarkdown(
  node: XmlNode,
  context?: RenderXmlContext,
): string {
  return renderBlockNodeToReaderMarkdown(node, context);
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

export function parseVideoTitleDimensions(title: string): {
  width?: string;
  height?: string;
} {
  const match = /^ed-video:(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(title.trim());
  if (!match) return {};
  return { width: match[1], height: match[2] };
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

/**
 * Selects `"github"` flavor only when the document uses GFM/block-slot features
 * (code fences, admonitions, display math, tables, standalone images/attachments),
 * allowing plain/inline comments to render via CommonMark's lightweight single TextView.
 */
export function needsGfmFlavor(markdown: string): boolean {
  if (/(?:^|\n)```/.test(markdown)) return true;
  if (
    /(?:^|\n)>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.test(markdown)
  ) {
    return true;
  }
  if (/(?:^|[^\\])\$\$/.test(markdown)) return true;
  if (/(?:^|\n)!\[/.test(markdown)) return true;
  if (/"ed-(?:img|file|video|web-snippet)/.test(markdown)) return true;
  if (/(?:^|\n)\|[^\n]+\|\n\|\s*---/.test(markdown)) return true;
  return false;
}
