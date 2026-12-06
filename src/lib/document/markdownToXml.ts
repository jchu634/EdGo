// Markdown -> XmlElementNode AST compiler and Ed XML document utilities.
// Supports dynamic 3+ backtick code fences, multi-backtick inline code spans,
// lossless escaped punctuation, and direct AST construction.

import {
  ADMONITION_TO_CALLOUT,
  type EdCalloutType,
} from "@/src/lib/document/registries";
import {
  serializeXmlNode,
  type XmlElementNode,
  type XmlNode,
} from "@/src/lib/document/xmlAst";
import { parseXml } from "@/src/lib/document/xmlParser";
import { xmlToMarkdown } from "@/src/lib/document/xmlToMarkdown";

const CALLOUT_TYPE_SET = new Set<EdCalloutType>([
  "info",
  "warning",
  "success",
  "error",
]);

const PASSTHROUGH_BLOCK_RE =
  /^<(?:figure|image|file|video|web-snippet|iframe|table)\b[\s\S]*>$/i;

const CODE_FENCE_OPEN_RE = /^(`{3,})([^\s`]*)\s*$/;

function isClosingFence(trimmedLine: string, fenceLen: number): boolean {
  if (trimmedLine.length < fenceLen) return false;
  for (let i = 0; i < trimmedLine.length; i++) {
    if (trimmedLine.charCodeAt(i) !== 96) return false; // '`'
  }
  return true;
}

export function parseCodeFenceFlags(rawInfo: string): {
  lang: string;
  runnable: boolean;
  lineNumbers: boolean;
} {
  const trimmed = rawInfo.trim();
  if (!trimmed) {
    return { lang: "", runnable: false, lineNumbers: false };
  }
  const match = /^(.*)~([rl]+)$/.exec(trimmed);
  if (!match) {
    return { lang: trimmed, runnable: false, lineNumbers: false };
  }
  const lang = match[1].trim();
  const flags = match[2];
  return {
    lang,
    runnable: flags.includes("r"),
    lineNumbers: flags.includes("l"),
  };
}

function isWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9]/.test(ch));
}

function pushText(nodes: XmlNode[], value: string): void {
  if (!value) return;
  const last = nodes[nodes.length - 1];
  if (last && last.type === "text") {
    last.value += value;
  } else {
    nodes.push({ type: "text", value });
  }
}

function makeEl(
  tag: string,
  children: XmlNode[] = [],
  attrs: Record<string, string> = {},
  selfClosing?: boolean,
): XmlElementNode {
  return selfClosing
    ? { type: "element", tag, attrs, children, selfClosing: true }
    : { type: "element", tag, attrs, children };
}

function findMatchingInlineBackticks(
  text: string,
  from: number,
  tickCount: number,
): number {
  const len = text.length;
  let pos = from;
  while (pos < len) {
    const idx = text.indexOf("`", pos);
    if (idx === -1) return -1;
    let end = idx;
    while (end < len && text[end] === "`") {
      end += 1;
    }
    if (end - idx === tickCount) {
      return idx;
    }
    pos = end;
  }
  return -1;
}

export function parseInlineMarkdownToXmlNodes(text: string): XmlNode[] {
  const out: XmlNode[] = [];
  let i = 0;
  const len = text.length;

  while (i < len) {
    // Escaped markdown punctuation
    if (
      text[i] === "\\" &&
      i + 1 < len &&
      "\\*_`[]$<>~|#-+!=().".includes(text[i + 1])
    ) {
      pushText(out, text[i + 1]);
      i += 2;
      continue;
    }

    // Inline code: `code` or multi-backtick ``a ` b``
    if (text[i] === "`") {
      let tickEnd = i;
      while (tickEnd < len && text[tickEnd] === "`") {
        tickEnd += 1;
      }
      const tickCount = tickEnd - i;
      const closeIdx = findMatchingInlineBackticks(text, tickEnd, tickCount);
      if (closeIdx !== -1 && closeIdx > tickEnd) {
        let code = text.slice(tickEnd, closeIdx);
        if (
          tickCount > 1 &&
          code.length >= 2 &&
          code.startsWith(" ") &&
          code.endsWith(" ") &&
          code.trim().length > 0
        ) {
          code = code.slice(1, -1);
        }
        out.push(makeEl("code", [{ type: "text", value: code }]));
        i = closeIdx + tickCount;
        continue;
      }
      // Unmatched backtick run: emit literally so inner backticks aren't re-matched
      pushText(out, text.slice(i, tickEnd));
      i = tickEnd;
      continue;
    }

    // Display/inline math: $$latex$$ or $latex$
    if (text[i] === "$") {
      if (text[i + 1] === "$") {
        const end = text.indexOf("$$", i + 2);
        if (end !== -1 && end > i + 2) {
          const latex = text.slice(i + 2, end).trim();
          if (latex.length > 0) {
            out.push(makeEl("math", [{ type: "text", value: latex }]));
            i = end + 2;
            continue;
          }
        }
      } else {
        const end = text.indexOf("$", i + 1);
        if (end !== -1 && end > i + 1) {
          const candidate = text.slice(i + 1, end);
          // Avoid matching currency like "$5 and $10" (starts/ends with whitespace)
          if (
            candidate.length > 0 &&
            !/^\s/.test(candidate) &&
            !/\s$/.test(candidate) &&
            !candidate.includes("\n")
          ) {
            out.push(makeEl("math", [{ type: "text", value: candidate }]));
            i = end + 1;
            continue;
          }
        }
      }
    }

    // Spoiler: ||text||
    if (text.startsWith("||", i)) {
      const end = text.indexOf("||", i + 2);
      if (end !== -1 && end > i + 2) {
        const inner = text.slice(i + 2, end);
        out.push(makeEl("spoiler", parseInlineMarkdownToXmlNodes(inner)));
        i = end + 2;
        continue;
      }
    }

    // Link: [label](url)
    if (text[i] === "[") {
      const closeBracket = text.indexOf("]", i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === "(") {
        const closeParen = text.indexOf(")", closeBracket + 2);
        if (closeParen !== -1) {
          const label = text.slice(i + 1, closeBracket);
          const href = text.slice(closeBracket + 2, closeParen).trim();
          if (href.length > 0) {
            out.push(
              makeEl("link", parseInlineMarkdownToXmlNodes(label || href), {
                href,
              }),
            );
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // Strip hair space separator emitted between colliding emphasis delimiters
    if (text[i] === "\u200A") {
      i += 1;
      continue;
    }

    // Bold + Italic: ***text***
    if (text.startsWith("***", i)) {
      const end = text.indexOf("***", i + 3);
      if (end !== -1 && end > i + 3) {
        const inner = text.slice(i + 3, end);
        if (!/^\s/.test(inner) && !/\s$/.test(inner)) {
          out.push(
            makeEl("bold", [
              makeEl("italic", parseInlineMarkdownToXmlNodes(inner)),
            ]),
          );
          i = end + 3;
          continue;
        }
      }
    }

    // Bold: **text**
    if (text.startsWith("**", i)) {
      const end = text.indexOf("**", i + 2);
      if (end !== -1 && end > i + 2) {
        const inner = text.slice(i + 2, end);
        out.push(makeEl("bold", parseInlineMarkdownToXmlNodes(inner)));
        i = end + 2;
        continue;
      }
    }

    // Strikethrough: ~~text~~
    if (text.startsWith("~~", i)) {
      const end = text.indexOf("~~", i + 2);
      if (end !== -1 && end > i + 2) {
        const inner = text.slice(i + 2, end);
        out.push(makeEl("strikethrough", parseInlineMarkdownToXmlNodes(inner)));
        i = end + 2;
        continue;
      }
    }

    // Legacy double-underscore underline: __text__
    if (text.startsWith("__", i)) {
      const end = text.indexOf("__", i + 2);
      if (end !== -1 && end > i + 2) {
        const inner = text.slice(i + 2, end);
        out.push(makeEl("underline", parseInlineMarkdownToXmlNodes(inner)));
        i = end + 2;
        continue;
      }
    }

    // Single-underscore underline: _text_ (word-boundary guarded so snake_case stays literal)
    if (text[i] === "_" && text[i + 1] !== "_" && !isWordChar(text[i - 1])) {
      let searchFrom = i + 1;
      let matchedEnd = -1;
      while (searchFrom < len) {
        const candidateEnd = text.indexOf("_", searchFrom);
        if (candidateEnd === -1) break;
        if (
          text[candidateEnd - 1] !== "\\" &&
          text[candidateEnd + 1] !== "_" &&
          !isWordChar(text[candidateEnd + 1])
        ) {
          matchedEnd = candidateEnd;
          break;
        }
        searchFrom = candidateEnd + 1;
      }
      if (matchedEnd !== -1 && matchedEnd > i + 1) {
        const inner = text.slice(i + 1, matchedEnd);
        if (!/^\s/.test(inner) && !/\s$/.test(inner)) {
          out.push(makeEl("underline", parseInlineMarkdownToXmlNodes(inner)));
          i = matchedEnd + 1;
          continue;
        }
      }
    }

    // Italic: *text* (not **)
    if (text[i] === "*" && text[i + 1] !== "*") {
      const end = text.indexOf("*", i + 1);
      if (end !== -1 && end > i + 1 && !text.startsWith("**", end)) {
        const inner = text.slice(i + 1, end);
        if (!/^\s/.test(inner) && !/\s$/.test(inner)) {
          out.push(makeEl("italic", parseInlineMarkdownToXmlNodes(inner)));
          i = end + 1;
          continue;
        }
      }
    }

    pushText(out, text[i]);
    i += 1;
  }

  return out;
}

export function paragraphLinesToXmlNode(lines: string[]): XmlElementNode {
  const children: XmlNode[] = [];
  for (let idx = 0; idx < lines.length; idx++) {
    if (idx > 0) {
      children.push(makeEl("break", [], {}, true));
    }
    for (const child of parseInlineMarkdownToXmlNodes(lines[idx])) {
      children.push(child);
    }
  }
  return makeEl("paragraph", children);
}

export function buildParagraphNodesFromLines(
  lines: string[],
): XmlElementNode[] {
  const groups: string[][] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (line.trim().length === 0) {
      if (current.length > 0) {
        groups.push(current);
        current = [];
      }
    } else {
      current.push(line);
    }
  }
  if (current.length > 0) groups.push(current);
  if (groups.length === 0) return [makeEl("paragraph", [])];
  return groups.map(paragraphLinesToXmlNode);
}

function unwrapFullSpoiler(text: string): string | null {
  const match = /^\|\|(.+)\|\|$/.exec(text.trim());
  if (!match || match[1].includes("||")) return null;
  return match[1];
}

export function pushBlockXmlNode(blocks: XmlNode[], block: XmlNode): void {
  if (
    blocks.length > 0 &&
    block.type === "element" &&
    block.tag === "spoiler"
  ) {
    const prev = blocks[blocks.length - 1];
    if (prev.type === "element" && prev.tag === "spoiler") {
      prev.children.push(...block.children);
      return;
    }
  }
  blocks.push(block);
}

function pushPassthroughXml(blocks: XmlNode[], rawXml: string): void {
  const parsed = parseXml(rawXml);
  if (parsed) {
    if (parsed.tag === "document") {
      for (const child of parsed.children) {
        blocks.push(child);
      }
    } else {
      blocks.push(parsed);
    }
  } else {
    blocks.push(paragraphLinesToXmlNode([rawXml]));
  }
}

export function parseMarkdownBlocksToXmlNodes(markdown: string): XmlNode[] {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: XmlNode[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.length === 0) {
      i += 1;
      continue;
    }

    // Multi-line or single-line <web-snippet ...>...</web-snippet> block
    if (/^<web-snippet\b/i.test(trimmed)) {
      const wsLines: string[] = [line];
      const selfClosingOrClosed =
        /<\/web-snippet>\s*$/i.test(trimmed) ||
        /^<web-snippet\b[^>]*\/>\s*$/i.test(trimmed);
      i += 1;
      if (!selfClosingOrClosed) {
        while (i < lines.length) {
          wsLines.push(lines[i]);
          const done = /<\/web-snippet>\s*$/i.test(lines[i].trim());
          i += 1;
          if (done) break;
        }
      }
      pushPassthroughXml(blocks, wsLines.join("\n").trim());
      continue;
    }

    // Preserved raw XML media block on its own line
    if (PASSTHROUGH_BLOCK_RE.test(trimmed)) {
      pushPassthroughXml(blocks, trimmed);
      i += 1;
      continue;
    }

    // Display math block: $$latex$$ or multi-line $$ ... $$
    if (trimmed.startsWith("$$")) {
      const singleLineMatch = /^\$\$(.+?)\$\$\s*$/.exec(trimmed);
      if (singleLineMatch && singleLineMatch[1].trim().length > 0) {
        blocks.push(
          makeEl("math", [{ type: "text", value: singleLineMatch[1].trim() }]),
        );
        i += 1;
        continue;
      }
      const firstBody = trimmed.slice(2);
      i += 1;
      const mathLines: string[] = [];
      if (firstBody.length > 0) {
        mathLines.push(firstBody);
      }
      while (i < lines.length) {
        const lineTrimmed = lines[i].trim();
        if (lineTrimmed === "$$") {
          i += 1;
          break;
        }
        if (lineTrimmed.endsWith("$$")) {
          const beforeClose = lineTrimmed.slice(0, -2);
          if (beforeClose.length > 0) {
            mathLines.push(beforeClose);
          }
          i += 1;
          break;
        }
        mathLines.push(lines[i]);
        i += 1;
      }
      const latex = mathLines.join("\n").trim();
      if (latex.length > 0) {
        blocks.push(makeEl("math", [{ type: "text", value: latex }]));
      }
      continue;
    }

    // Dynamic 3+ backtick fenced code block: ```lang[~rl] ... ```
    const fenceMatch = CODE_FENCE_OPEN_RE.exec(trimmed);
    if (fenceMatch) {
      const fenceLen = fenceMatch[1].length;
      const { lang, runnable, lineNumbers } = parseCodeFenceFlags(
        fenceMatch[2] ?? "",
      );
      i += 1;
      const codeLines: string[] = [];
      while (i < lines.length && !isClosingFence(lines[i].trim(), fenceLen)) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && isClosingFence(lines[i].trim(), fenceLen)) {
        i += 1;
      }
      const code = codeLines.join("\n");
      if (lang.length > 0 || runnable || lineNumbers) {
        const attrs: Record<string, string> = {
          language: lang || "txt",
          runnable: runnable ? "true" : "false",
        };
        if (lineNumbers) {
          attrs["line-numbers"] = "true";
        }
        blocks.push(
          makeEl(
            "snippet",
            [
              makeEl(
                "snippet-file",
                code ? [{ type: "text", value: code }] : [],
                { id: "code" },
              ),
            ],
            attrs,
          ),
        );
      } else {
        blocks.push(makeEl("pre", code ? [{ type: "text", value: code }] : []));
      }
      continue;
    }

    // Legacy fenced callout or spoiler: :::info ... ::: or :::spoiler ... :::
    const containerMatch = /^:::(info|warning|success|error|spoiler)\s*$/i.exec(
      trimmed,
    );
    if (containerMatch) {
      const kind = containerMatch[1].toLowerCase();
      i += 1;
      const bodyLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== ":::") {
        bodyLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim() === ":::") {
        i += 1;
      }
      const innerParagraphs = buildParagraphNodesFromLines(bodyLines);
      if (kind === "spoiler") {
        pushBlockXmlNode(blocks, makeEl("spoiler", innerParagraphs));
      } else if (CALLOUT_TYPE_SET.has(kind as EdCalloutType)) {
        blocks.push(makeEl("callout", innerParagraphs, { type: kind }));
      }
      continue;
    }

    // Heading: # .. ####
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const rawHeading = headingMatch[2].trim();
      const unwrapped = unwrapFullSpoiler(rawHeading);
      const content = parseInlineMarkdownToXmlNodes(unwrapped ?? rawHeading);
      const headingEl = makeEl("heading", content, { level: String(level) });
      pushBlockXmlNode(
        blocks,
        unwrapped !== null ? makeEl("spoiler", [headingEl]) : headingEl,
      );
      i += 1;
      continue;
    }

    // Standalone spoiler paragraph: ||hidden text||
    const fullSpoilerMatch = /^\|\|(.+)\|\|$/.exec(trimmed);
    if (fullSpoilerMatch && !fullSpoilerMatch[1].includes("||")) {
      const spoilerLines: string[] = [];
      while (i < lines.length) {
        const m = /^\|\|(.+)\|\|$/.exec(lines[i].trim());
        if (!m || m[1].includes("||")) break;
        spoilerLines.push(m[1]);
        i += 1;
      }
      pushBlockXmlNode(
        blocks,
        makeEl("spoiler", [paragraphLinesToXmlNode(spoilerLines)]),
      );
      continue;
    }

    // Legacy spoiler shorthand: >! text
    if (/^>!\s?/.test(trimmed)) {
      const spoilerLines: string[] = [];
      while (i < lines.length && /^>!\s?/.test(lines[i].trim())) {
        spoilerLines.push(lines[i].trim().replace(/^>!\s?/, ""));
        i += 1;
      }
      pushBlockXmlNode(
        blocks,
        makeEl("spoiler", [paragraphLinesToXmlNode(spoilerLines)]),
      );
      continue;
    }

    // Blockquote or GitHub Admonition callout: > [!NOTE] ... or > text
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (
        i < lines.length &&
        /^>\s?/.test(lines[i].trim()) &&
        !/^>!\s?/.test(lines[i].trim())
      ) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      const admonitionMatch =
        quoteLines.length > 0
          ? /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i.exec(
              quoteLines[0].trim(),
            )
          : null;
      if (admonitionMatch) {
        const calloutType =
          ADMONITION_TO_CALLOUT[admonitionMatch[1].toUpperCase()] ?? "info";
        const bodyLines = quoteLines.slice(1);
        blocks.push(
          makeEl("callout", buildParagraphNodesFromLines(bodyLines), {
            type: calloutType,
          }),
        );
      } else {
        blocks.push(
          makeEl("blockquote", buildParagraphNodesFromLines(quoteLines)),
        );
      }
      continue;
    }

    // Bullet list: - item or * item
    if (/^[-*]\s+/.test(trimmed)) {
      const rawItems: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        rawItems.push(lines[i].trim().replace(/^[-*]\s+/, ""));
        i += 1;
      }
      const allSpoiler =
        rawItems.length > 0 &&
        rawItems.every((item) => unwrapFullSpoiler(item) !== null);
      const items = rawItems.map((itemText) => {
        const text = allSpoiler
          ? (unwrapFullSpoiler(itemText) ?? itemText)
          : itemText;
        return makeEl("list-item", [
          makeEl("paragraph", parseInlineMarkdownToXmlNodes(text)),
        ]);
      });
      const listEl = makeEl("list", items, { style: "bullet" });
      pushBlockXmlNode(
        blocks,
        allSpoiler ? makeEl("spoiler", [listEl]) : listEl,
      );
      continue;
    }

    // Numbered list: 1. item
    if (/^\d+\.\s+/.test(trimmed)) {
      const rawItems: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        rawItems.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      const allSpoiler =
        rawItems.length > 0 &&
        rawItems.every((item) => unwrapFullSpoiler(item) !== null);
      const items = rawItems.map((itemText) => {
        const text = allSpoiler
          ? (unwrapFullSpoiler(itemText) ?? itemText)
          : itemText;
        return makeEl("list-item", [
          makeEl("paragraph", parseInlineMarkdownToXmlNodes(text)),
        ]);
      });
      const listEl = makeEl("list", items, { style: "number" });
      pushBlockXmlNode(
        blocks,
        allSpoiler ? makeEl("spoiler", [listEl]) : listEl,
      );
      continue;
    }

    // Regular paragraph (consume until blank line or start of a block construct)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrimmed = cur.trim();
      if (
        curTrimmed.length === 0 ||
        /^<web-snippet\b/i.test(curTrimmed) ||
        PASSTHROUGH_BLOCK_RE.test(curTrimmed) ||
        curTrimmed.startsWith("$$") ||
        /^`{3,}/.test(curTrimmed) ||
        /^:::(info|warning|success|error|spoiler)\s*$/i.test(curTrimmed) ||
        /^#{1,4}\s+/.test(curTrimmed) ||
        /^\|\|[^|]+\|\|$/.test(curTrimmed) ||
        /^>!\s?/.test(curTrimmed) ||
        /^>\s?/.test(curTrimmed) ||
        /^[-*]\s+/.test(curTrimmed) ||
        /^\d+\.\s+/.test(curTrimmed)
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }

    if (paraLines.length > 0) {
      blocks.push(paragraphLinesToXmlNode(paraLines));
    } else if (i < lines.length) {
      // Defensive progress guarantee against malformed lines
      blocks.push(paragraphLinesToXmlNode([lines[i]]));
      i += 1;
    }
  }

  return blocks;
}

export function markdownToXmlAst(markdown: string): XmlElementNode {
  const blocks = parseMarkdownBlocksToXmlNodes(markdown);
  return {
    type: "document",
    tag: "document",
    attrs: { version: "2.0" },
    children: blocks.length > 0 ? blocks : [makeEl("paragraph", [])],
  };
}

export function markdownToEdXml(markdown: string): string {
  return serializeXmlNode(markdownToXmlAst(markdown));
}

export function edXmlToMarkdown(xml: string): string {
  const trimmed = xml.trim();
  if (!trimmed) return "";
  if (!trimmed.startsWith("<")) return trimmed;

  const ast = parseXml(trimmed);
  if (!ast) return trimmed;

  return xmlToMarkdown(ast, { target: "editor" });
}

export function isValidEdXml(xml: string): boolean {
  const trimmed = xml.trim();
  if (!trimmed.startsWith("<document") || !trimmed.endsWith("</document>")) {
    return false;
  }
  const ast = parseXml(trimmed);
  return ast !== null && ast.tag === "document";
}

export function edXmlToPlaintext(xml: string): string {
  const trimmed = xml.trim();
  if (!trimmed) return "";
  if (!trimmed.startsWith("<")) return trimmed;

  const ast = parseXml(trimmed);
  if (!ast) {
    return trimmed
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  const parts: string[] = [];
  const walk = (node: XmlNode) => {
    if (node.type === "text") {
      parts.push(node.value);
      return;
    }
    if (node.tag === "break" || node.tag === "br") {
      parts.push("\n");
      return;
    }
    for (const child of node.children) {
      walk(child);
    }
    if (
      node.tag === "paragraph" ||
      node.tag === "p" ||
      node.tag === "heading" ||
      node.tag === "list-item" ||
      node.tag === "li" ||
      node.tag === "pre" ||
      node.tag === "snippet"
    ) {
      parts.push("\n");
    }
  };
  walk(ast);
  return parts
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function hasMeaningfulContent(
  text: string,
  mode: "markdown" | "xml" = "markdown",
): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (mode === "xml") {
    const ast = parseXml(trimmed);
    if (!ast) return false;
    if (edXmlToPlaintext(trimmed).length > 0) return true;
    return /<(?:image|file|video|web-snippet|math)\b/i.test(trimmed);
  }
  return trimmed.length > 0;
}
