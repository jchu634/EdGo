import type { XmlElementNode, XmlNode } from "@/src/lib/renderXML";

// ---------------------------------------------------------------------------
// XML Escaping & Unescaping

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function unescapeXml(text: string): string {
  return text.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g,
    (match, entity: string) => {
      switch (entity) {
        case "amp":
          return "&";
        case "lt":
          return "<";
        case "gt":
          return ">";
        case "quot":
          return '"';
        case "apos":
          return "'";
        default: {
          if (entity.startsWith("#x") || entity.startsWith("#X")) {
            const code = Number.parseInt(entity.slice(2), 16);
            return Number.isFinite(code) ? String.fromCodePoint(code) : match;
          }
          if (entity.startsWith("#")) {
            const code = Number.parseInt(entity.slice(1), 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : match;
          }
          return match;
        }
      }
    },
  );
}

// ---------------------------------------------------------------------------
// Pure-JS Ed XML Parser (produces the same XmlNode AST used by renderXML.tsx)

function parseAttributes(attrSource: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe =
    /([A-Za-z_][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of attrSource.matchAll(attrRe)) {
    const name = match[1];
    const rawVal = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[name] = unescapeXml(rawVal);
  }
  return attrs;
}

export function parseEdXmlToAst(xml: string): XmlElementNode | null {
  const trimmed = xml.trim();
  if (!trimmed.startsWith("<")) return null;

  const syntheticRoot: XmlElementNode = {
    type: "document",
    tag: "__root__",
    attrs: {},
    children: [],
  };
  const stack: XmlElementNode[] = [syntheticRoot];

  let i = 0;
  const len = trimmed.length;

  while (i < len) {
    const lt = trimmed.indexOf("<", i);
    if (lt === -1) {
      const text = unescapeXml(trimmed.slice(i));
      if (text.length > 0) {
        stack[stack.length - 1].children.push({ type: "text", value: text });
      }
      break;
    }

    if (lt > i) {
      const text = unescapeXml(trimmed.slice(i, lt));
      if (text.length > 0) {
        stack[stack.length - 1].children.push({ type: "text", value: text });
      }
    }

    // Comment <!-- ... -->
    if (trimmed.startsWith("<!--", lt)) {
      const end = trimmed.indexOf("-->", lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }

    // CDATA <![CDATA[ ... ]]>
    if (trimmed.startsWith("<![CDATA[", lt)) {
      const end = trimmed.indexOf("]]>", lt + 9);
      const cdata =
        end === -1 ? trimmed.slice(lt + 9) : trimmed.slice(lt + 9, end);
      if (cdata.length > 0) {
        stack[stack.length - 1].children.push({ type: "text", value: cdata });
      }
      i = end === -1 ? len : end + 3;
      continue;
    }

    // XML declaration <? ... ?> or DOCTYPE <! ... >
    if (trimmed.startsWith("<?", lt) || trimmed.startsWith("<!", lt)) {
      const end = trimmed.indexOf(">", lt + 2);
      i = end === -1 ? len : end + 1;
      continue;
    }

    // Find closing '>' outside quotes
    let gt = -1;
    let quote: string | null = null;
    for (let j = lt + 1; j < len; j++) {
      const ch = trimmed[j];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        gt = j;
        break;
      }
    }

    if (gt === -1) {
      // Unterminated tag — treat remainder as text
      const text = unescapeXml(trimmed.slice(lt));
      if (text.length > 0) {
        stack[stack.length - 1].children.push({ type: "text", value: text });
      }
      break;
    }

    const inside = trimmed.slice(lt + 1, gt).trim();
    i = gt + 1;

    if (!inside) continue;

    // Closing tag </tag>
    if (inside.startsWith("/")) {
      const closeTag = inside.slice(1).trim().toLowerCase();
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].tag === closeTag) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    const selfClosing = inside.endsWith("/");
    const body = selfClosing ? inside.slice(0, -1).trim() : inside;
    const spaceIdx = body.search(/\s/);
    const tag = (
      spaceIdx === -1 ? body : body.slice(0, spaceIdx)
    ).toLowerCase();
    const attrSource = spaceIdx === -1 ? "" : body.slice(spaceIdx + 1);
    const attrs = attrSource ? parseAttributes(attrSource) : {};

    const node: XmlElementNode = {
      type: tag === "document" ? "document" : "element",
      tag,
      attrs,
      children: [],
      ...(selfClosing ? { selfClosing: true } : {}),
    };

    stack[stack.length - 1].children.push(node);
    if (!selfClosing) {
      stack.push(node);
    }
  }

  const docNode = syntheticRoot.children.find(
    (c): c is XmlElementNode =>
      (c.type === "document" || c.type === "element") && c.tag === "document",
  );
  if (docNode) return docNode;

  const firstElement = syntheticRoot.children.find(
    (c): c is XmlElementNode => c.type === "element" || c.type === "document",
  );
  if (!firstElement) return null;

  return {
    type: "document",
    tag: "document",
    attrs: { version: "2.0" },
    children: syntheticRoot.children,
  };
}

function serializeXmlNode(node: XmlNode): string {
  if (node.type === "text") {
    return escapeXml(node.value);
  }
  const attrPairs = Object.entries(node.attrs)
    .map(([k, v]) => ` ${k}="${escapeXml(v)}"`)
    .join("");
  if (node.selfClosing && node.children.length === 0) {
    return `<${node.tag}${attrPairs}/>`;
  }
  const inner = node.children.map(serializeXmlNode).join("");
  return `<${node.tag}${attrPairs}>${inner}</${node.tag}>`;
}

export function isValidEdXml(xml: string): boolean {
  const trimmed = xml.trim();
  if (!trimmed.startsWith("<document") || !trimmed.endsWith("</document>")) {
    return false;
  }
  const ast = parseEdXmlToAst(trimmed);
  return ast !== null && ast.tag === "document";
}

// ---------------------------------------------------------------------------
// Markdown -> Ed XML

export type EdCalloutType = "info" | "warning" | "success" | "error";

export interface WebSnippetData {
  html: string;
  css: string;
  js: string;
  attrs?: Record<string, string>;
}

const DEFAULT_WEB_SNIPPET_ATTRS: Record<string, string> = {
  layout: "compact",
  "default-tab": "preview",
};

export function extractWebSnippetData(node: XmlElementNode): WebSnippetData {
  let html = "";
  let css = "";
  let js = "";

  for (const child of node.children) {
    if (child.type !== "element" || child.tag !== "web-snippet-file") {
      continue;
    }
    const lang = (child.attrs.language ?? "").trim().toLowerCase();
    const content = extractRawText(child.children);
    if (lang === "html") {
      html = content;
    } else if (lang === "css") {
      css = content;
    } else if (lang === "js" || lang === "javascript") {
      js = content;
    }
  }

  const attrs =
    Object.keys(node.attrs).length > 0 ? { ...node.attrs } : undefined;
  return { html, css, js, attrs };
}

export function serializeWebSnippetXml(data: WebSnippetData): string {
  const attrs =
    data.attrs && Object.keys(data.attrs).length > 0
      ? data.attrs
      : DEFAULT_WEB_SNIPPET_ATTRS;
  const attrPairs = Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${escapeXml(v)}"`)
    .join("");
  return (
    `<web-snippet${attrPairs}>` +
    `<web-snippet-file language="html">${escapeXml(data.html)}</web-snippet-file>` +
    `<web-snippet-file language="css">${escapeXml(data.css)}</web-snippet-file>` +
    `<web-snippet-file language="js">${escapeXml(data.js)}</web-snippet-file>` +
    "</web-snippet>"
  );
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

export const CALLOUT_TO_ADMONITION: Record<EdCalloutType, string> = {
  info: "NOTE",
  warning: "WARNING",
  success: "TIP",
  error: "CAUTION",
};

export const ADMONITION_TO_CALLOUT: Record<string, EdCalloutType> = {
  NOTE: "info",
  IMPORTANT: "info",
  WARNING: "warning",
  TIP: "success",
  CAUTION: "error",
};

const PASSTHROUGH_BLOCK_RE =
  /^<(?:figure|image|file|video|web-snippet|iframe|table)\b[\s\S]*>$/i;

function isWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9]/.test(ch));
}

function parseInlineMarkdownToXml(text: string): string {
  let out = "";
  let i = 0;
  const len = text.length;

  while (i < len) {
    // Escaped markdown punctuation
    if (
      text[i] === "\\" &&
      i + 1 < len &&
      "\\*_`[]$<>~|#-+!=().".includes(text[i + 1])
    ) {
      out += escapeXml(text[i + 1]);
      i += 2;
      continue;
    }

    // Inline code: `code`
    if (text[i] === "`") {
      const end = text.indexOf("`", i + 1);
      if (end !== -1 && end > i + 1) {
        const code = text.slice(i + 1, end);
        out += `<code>${escapeXml(code)}</code>`;
        i = end + 1;
        continue;
      }
    }

    // Display/inline math: $$latex$$ or $latex$
    if (text[i] === "$") {
      if (text[i + 1] === "$") {
        const end = text.indexOf("$$", i + 2);
        if (end !== -1 && end > i + 2) {
          const latex = text.slice(i + 2, end).trim();
          if (latex.length > 0) {
            out += `<math>${escapeXml(latex)}</math>`;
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
            out += `<math>${escapeXml(candidate)}</math>`;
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
        out += `<spoiler>${parseInlineMarkdownToXml(inner)}</spoiler>`;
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
            out += `<link href="${escapeXml(href)}">${parseInlineMarkdownToXml(label || href)}</link>`;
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
          out += `<bold><italic>${parseInlineMarkdownToXml(inner)}</italic></bold>`;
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
        out += `<bold>${parseInlineMarkdownToXml(inner)}</bold>`;
        i = end + 2;
        continue;
      }
    }

    // Strikethrough: ~~text~~
    if (text.startsWith("~~", i)) {
      const end = text.indexOf("~~", i + 2);
      if (end !== -1 && end > i + 2) {
        const inner = text.slice(i + 2, end);
        out += `<strikethrough>${parseInlineMarkdownToXml(inner)}</strikethrough>`;
        i = end + 2;
        continue;
      }
    }

    // Legacy double-underscore underline: __text__
    if (text.startsWith("__", i)) {
      const end = text.indexOf("__", i + 2);
      if (end !== -1 && end > i + 2) {
        const inner = text.slice(i + 2, end);
        out += `<underline>${parseInlineMarkdownToXml(inner)}</underline>`;
        i = end + 2;
        continue;
      }
    }

    // Enriched-markdown single-underscore underline: _text_ (word-boundary guarded so snake_case stays literal)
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
          out += `<underline>${parseInlineMarkdownToXml(inner)}</underline>`;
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
          out += `<italic>${parseInlineMarkdownToXml(inner)}</italic>`;
          i = end + 1;
          continue;
        }
      }
    }

    out += escapeXml(text[i]);
    i += 1;
  }

  return out;
}

function paragraphLinesToXml(lines: string[]): string {
  const inner = lines
    .map((line) => parseInlineMarkdownToXml(line))
    .join("<break/>");
  return `<paragraph>${inner}</paragraph>`;
}

function unwrapFullSpoiler(text: string): string | null {
  const match = /^\|\|(.+)\|\|$/.exec(text.trim());
  if (!match || match[1].includes("||")) return null;
  return match[1];
}

function pushBlock(blocks: string[], block: string): void {
  const SPOILER_OPEN = "<spoiler>";
  const SPOILER_CLOSE = "</spoiler>";
  if (
    blocks.length > 0 &&
    block.startsWith(SPOILER_OPEN) &&
    block.endsWith(SPOILER_CLOSE) &&
    blocks[blocks.length - 1].startsWith(SPOILER_OPEN) &&
    blocks[blocks.length - 1].endsWith(SPOILER_CLOSE)
  ) {
    const prevInner = blocks[blocks.length - 1].slice(
      SPOILER_OPEN.length,
      -SPOILER_CLOSE.length,
    );
    const nextInner = block.slice(SPOILER_OPEN.length, -SPOILER_CLOSE.length);
    blocks[blocks.length - 1] =
      `${SPOILER_OPEN}${prevInner}${nextInner}${SPOILER_CLOSE}`;
    return;
  }
  blocks.push(block);
}

const CALLOUT_TYPES = new Set<EdCalloutType>([
  "info",
  "warning",
  "success",
  "error",
]);

export function markdownToEdXml(markdown: string): string {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Skip blank lines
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
      blocks.push(wsLines.join("\n").trim());
      continue;
    }

    // Preserved raw XML media block on its own line (e.g. <figure>...</figure>, <image .../>, <file .../>)
    if (PASSTHROUGH_BLOCK_RE.test(trimmed)) {
      blocks.push(trimmed);
      i += 1;
      continue;
    }

    // Display math block: $$latex$$ on its own line or multi-line $$ ... $$
    if (trimmed.startsWith("$$")) {
      const singleLineMatch = /^\$\$(.+?)\$\$\s*$/.exec(trimmed);
      if (singleLineMatch && singleLineMatch[1].trim().length > 0) {
        blocks.push(`<math>${escapeXml(singleLineMatch[1].trim())}</math>`);
        i += 1;
        continue;
      }
      // Multi-line display math: either `$$` on its own line or `$$firstLine ... lastLine$$`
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
        blocks.push(`<math>${escapeXml(latex)}</math>`);
      }
      continue;
    }

    // Fenced code block: ```lang[~rl] ... ```
    const fenceMatch = /^```([^\s`]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      const { lang, runnable, lineNumbers } = parseCodeFenceFlags(
        fenceMatch[1] ?? "",
      );
      i += 1;
      const codeLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== "```") {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim() === "```") {
        i += 1;
      }
      const code = escapeXml(codeLines.join("\n"));
      if (lang.length > 0 || runnable || lineNumbers) {
        const effectiveLang = lang || "txt";
        const runnableAttr = runnable ? "true" : "false";
        const lineNumbersAttr = lineNumbers ? ' line-numbers="true"' : "";
        blocks.push(
          `<snippet language="${escapeXml(effectiveLang)}" runnable="${runnableAttr}"${lineNumbersAttr}><snippet-file id="code">${code}</snippet-file></snippet>`,
        );
      } else {
        blocks.push(`<pre>${code}</pre>`);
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
      const innerParagraphs = buildParagraphsFromLines(bodyLines);
      if (kind === "spoiler") {
        pushBlock(blocks, `<spoiler>${innerParagraphs}</spoiler>`);
      } else if (CALLOUT_TYPES.has(kind as EdCalloutType)) {
        blocks.push(`<callout type="${kind}">${innerParagraphs}</callout>`);
      }
      continue;
    }

    // Heading: # .. ####
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const rawHeading = headingMatch[2].trim();
      const unwrapped = unwrapFullSpoiler(rawHeading);
      const content = parseInlineMarkdownToXml(unwrapped ?? rawHeading);
      const headingXml = `<heading level="${level}">${content}</heading>`;
      pushBlock(
        blocks,
        unwrapped !== null ? `<spoiler>${headingXml}</spoiler>` : headingXml,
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
      pushBlock(
        blocks,
        `<spoiler>${paragraphLinesToXml(spoilerLines)}</spoiler>`,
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
      pushBlock(
        blocks,
        `<spoiler>${paragraphLinesToXml(spoilerLines)}</spoiler>`,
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
          `<callout type="${calloutType}">${buildParagraphsFromLines(bodyLines)}</callout>`,
        );
      } else {
        blocks.push(
          `<blockquote>${buildParagraphsFromLines(quoteLines)}</blockquote>`,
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
        return `<list-item><paragraph>${parseInlineMarkdownToXml(text)}</paragraph></list-item>`;
      });
      const listXml = `<list style="bullet">${items.join("")}</list>`;
      pushBlock(blocks, allSpoiler ? `<spoiler>${listXml}</spoiler>` : listXml);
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
        return `<list-item><paragraph>${parseInlineMarkdownToXml(text)}</paragraph></list-item>`;
      });
      const listXml = `<list style="number">${items.join("")}</list>`;
      pushBlock(blocks, allSpoiler ? `<spoiler>${listXml}</spoiler>` : listXml);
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
        /^```/.test(curTrimmed) ||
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
      blocks.push(paragraphLinesToXml(paraLines));
    } else if (i < lines.length) {
      // Defensive progress guarantee: if a line triggered a block break above
      // without being consumed by its handler, treat it as a paragraph line so
      // malformed input can never cause an infinite loop.
      blocks.push(paragraphLinesToXml([lines[i]]));
      i += 1;
    }
  }

  if (blocks.length === 0) {
    return '<document version="2.0"><paragraph></paragraph></document>';
  }

  return `<document version="2.0">${blocks.join("")}</document>`;
}

function buildParagraphsFromLines(lines: string[]): string {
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
  if (groups.length === 0) return "<paragraph></paragraph>";
  return groups.map(paragraphLinesToXml).join("");
}

// ---------------------------------------------------------------------------
// Ed XML -> Markdown (for editing existing posts / comments / answers)

const PASSTHROUGH_TAGS = new Set([
  "figure",
  "image",
  "file",
  "video",
  "web-snippet",
  "iframe",
  "table",
]);

function extractRawText(nodes: readonly XmlNode[]): string {
  let out = "";
  for (const n of nodes) {
    if (n.type === "text") {
      out += n.value;
    } else {
      out += extractRawText(n.children);
    }
  }
  return out;
}

type EdInlineMarkKey = "underline" | "strikethrough" | "italic" | "bold";

interface EdInlineMarks {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
}

interface EdInlineRun {
  md: string;
  marks: EdInlineMarks;
}

const EMPTY_ED_MARKS: EdInlineMarks = {
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
};

const ED_MARK_ORDER: readonly EdInlineMarkKey[] = [
  "underline",
  "strikethrough",
  "italic",
  "bold",
];

const ED_MARK_DELIM: Record<EdInlineMarkKey, string> = {
  underline: "_",
  strikethrough: "~~",
  italic: "*",
  bold: "**",
};

function wrapEdInlineDelim(content: string, delim: string): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(content);
  if (!match?.[2]) return content;
  return `${match[1]}${delim}${match[2]}${delim}${match[3]}`;
}

function appendEdAvoidingDelimCollision(acc: string, next: string): string {
  if (!acc || !next) return acc + next;
  const last = acc[acc.length - 1];
  const first = next[0];
  if (
    (last === "*" && first === "*") ||
    (last === "_" && first === "_") ||
    (last === "~" && first === "~")
  ) {
    return `${acc}\u200A${next}`;
  }
  return acc + next;
}

function collectEdInlineRuns(
  node: XmlNode,
  marks: EdInlineMarks,
): EdInlineRun[] {
  if (node.type === "text") {
    return node.value ? [{ md: node.value, marks }] : [];
  }
  switch (node.tag) {
    case "bold":
    case "b":
      return node.children.flatMap((c) =>
        collectEdInlineRuns(c, { ...marks, bold: true }),
      );
    case "italic":
    case "i":
      return node.children.flatMap((c) =>
        collectEdInlineRuns(c, { ...marks, italic: true }),
      );
    case "underline":
    case "u":
      return node.children.flatMap((c) =>
        collectEdInlineRuns(c, { ...marks, underline: true }),
      );
    case "strikethrough":
    case "s":
    case "del":
      return node.children.flatMap((c) =>
        collectEdInlineRuns(c, { ...marks, strikethrough: true }),
      );
    case "spoiler": {
      const inner = renderInlineNodesToMarkdown(node.children);
      return inner ? [{ md: `||${inner}||`, marks }] : [];
    }
    case "code": {
      const inner = extractRawText(node.children);
      return inner ? [{ md: `\`${inner}\``, marks }] : [];
    }
    case "link": {
      const href = node.attrs.href ?? "";
      const inner = renderInlineNodesToMarkdown(node.children) || href;
      const md = href ? `[${inner}](${href})` : inner;
      return md ? [{ md, marks }] : [];
    }
    case "math": {
      const latex = extractRawText(node.children).trim();
      return latex ? [{ md: `$${latex}$`, marks }] : [];
    }
    case "break":
    case "br":
      return [{ md: "\n", marks: EMPTY_ED_MARKS }];
    default: {
      if (PASSTHROUGH_TAGS.has(node.tag)) {
        return [{ md: `\n${serializeXmlNode(node)}\n`, marks: EMPTY_ED_MARKS }];
      }
      return node.children.flatMap((c) => collectEdInlineRuns(c, marks));
    }
  }
}

function serializeEdInlineRuns(runs: readonly EdInlineRun[]): string {
  let out = "";
  let i = 0;

  while (i < runs.length) {
    const run = runs[i];
    let bestMark: EdInlineMarkKey | null = null;
    let bestEnd = i;

    for (const mark of ED_MARK_ORDER) {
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
      out = appendEdAvoidingDelimCollision(out, run.md);
      i += 1;
      continue;
    }

    const stripped = runs.slice(i, bestEnd).map((r) => ({
      ...r,
      marks: { ...r.marks, [bestMark]: false },
    }));
    const innerMd = serializeEdInlineRuns(stripped);
    const wrapped = wrapEdInlineDelim(innerMd, ED_MARK_DELIM[bestMark]);
    out = appendEdAvoidingDelimCollision(out, wrapped);
    i = bestEnd;
  }

  return out;
}

function renderInlineNodesToMarkdown(nodes: readonly XmlNode[]): string {
  const runs = nodes
    .flatMap((n) => collectEdInlineRuns(n, EMPTY_ED_MARKS))
    .filter((r) => r.md.length > 0);
  if (runs.length === 0) return "";
  return serializeEdInlineRuns(runs);
}

function wrapEdSpoilerLine(line: string): string {
  const trimmed = line.trim();
  if (!trimmed) return "";
  if (
    trimmed.startsWith("$$") ||
    trimmed.startsWith("![") ||
    /^<(?:figure|image|file|video|web-snippet|iframe|table)\b/i.test(trimmed) ||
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

function renderBlockNodesToMarkdown(nodes: readonly XmlNode[]): string[] {
  const blocks: string[] = [];

  for (const node of nodes) {
    if (node.type === "text") {
      const trimmed = node.value.trim();
      if (trimmed.length > 0) {
        blocks.push(trimmed);
      }
      continue;
    }

    if (PASSTHROUGH_TAGS.has(node.tag)) {
      blocks.push(serializeXmlNode(node));
      continue;
    }

    switch (node.tag) {
      case "document": {
        blocks.push(...renderBlockNodesToMarkdown(node.children));
        break;
      }
      case "paragraph":
      case "p": {
        const md = renderInlineNodesToMarkdown(node.children);
        if (md.length > 0) {
          blocks.push(md);
        }
        break;
      }
      case "heading": {
        const level = Math.min(
          Math.max(Number(node.attrs.level ?? node.attrs.number) || 1, 1),
          4,
        );
        const text = renderInlineNodesToMarkdown(node.children).trim();
        if (text.length > 0) {
          blocks.push(`${"#".repeat(level)} ${text}`);
        }
        break;
      }
      case "pre":
      case "codeblock": {
        const code = extractRawText(node.children);
        blocks.push(`\`\`\`\n${code}\n\`\`\``);
        break;
      }
      case "snippet": {
        const lang = (node.attrs.language ?? "").trim();
        const fileNode = node.children.find(
          (c): c is XmlElementNode =>
            c.type === "element" && c.tag === "snippet-file",
        );
        const code = extractRawText((fileNode ?? node).children);
        const flags =
          (node.attrs.runnable === "true" ? "r" : "") +
          (node.attrs["line-numbers"] === "true" ? "l" : "");
        const info = flags ? `${lang || "txt"}~${flags}` : lang;
        blocks.push(`\`\`\`${info}\n${code}\n\`\`\``);
        break;
      }
      case "list": {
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
            const itemBlocks = renderBlockNodesToMarkdown(child.children);
            const itemText = itemBlocks.join("\n").trim();
            if (itemText.length > 0) {
              lines.push(`${prefix}${itemText}`);
            }
          }
        }
        if (lines.length > 0) {
          blocks.push(lines.join("\n"));
        }
        break;
      }
      case "blockquote": {
        const inner = renderBlockNodesToMarkdown(node.children);
        const text =
          inner.length > 0
            ? inner.join("\n\n")
            : renderInlineNodesToMarkdown(node.children).trim();
        if (text.length > 0) {
          blocks.push(
            text
              .split("\n")
              .map((l) => `> ${l}`)
              .join("\n"),
          );
        }
        break;
      }
      case "callout": {
        const rawType = (node.attrs.type ?? "info") as EdCalloutType;
        const type: EdCalloutType = CALLOUT_TYPES.has(rawType)
          ? rawType
          : "info";
        const admonition = CALLOUT_TO_ADMONITION[type];
        const inner = renderBlockNodesToMarkdown(node.children);
        const text =
          inner.length > 0
            ? inner.join("\n\n")
            : renderInlineNodesToMarkdown(node.children).trim();
        const quotedBody = text
          .split("\n")
          .map((l) => (l.length > 0 ? `> ${l}` : ">"))
          .join("\n");
        blocks.push(`> [!${admonition}]\n${quotedBody}`);
        break;
      }
      case "spoiler": {
        const inner = renderBlockNodesToMarkdown(node.children);
        const text =
          inner.length > 0
            ? inner.join("\n\n")
            : renderInlineNodesToMarkdown(node.children).trim();
        if (text.length > 0) {
          let inCodeFence = false;
          blocks.push(
            text
              .split("\n")
              .map((l) => {
                const t = l.trim();
                if (t.startsWith("```")) {
                  inCodeFence = !inCodeFence;
                  return l;
                }
                if (inCodeFence || t.length === 0) return l;
                return wrapEdSpoilerLine(l);
              })
              .join("\n"),
          );
        }
        break;
      }
      case "math": {
        const latex = extractRawText(node.children).trim();
        if (latex.length > 0) {
          blocks.push(
            latex.includes("\n") ? `$$\n${latex}\n$$` : `$$${latex}$$`,
          );
        }
        break;
      }
      default: {
        const fallback = renderInlineNodesToMarkdown([node]).trim();
        if (fallback.length > 0) {
          blocks.push(fallback);
        }
      }
    }
  }

  return blocks;
}

export function edXmlToMarkdown(xml: string): string {
  const trimmed = xml.trim();
  if (!trimmed) return "";
  if (!trimmed.startsWith("<")) return trimmed;

  const ast = parseEdXmlToAst(trimmed);
  if (!ast) return trimmed;

  return renderBlockNodesToMarkdown(ast.children).join("\n\n");
}

export function edXmlToPlaintext(xml: string): string {
  const trimmed = xml.trim();
  if (!trimmed) return "";
  if (!trimmed.startsWith("<")) return trimmed;

  const ast = parseEdXmlToAst(trimmed);
  if (!ast)
    return trimmed
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();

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
    const ast = parseEdXmlToAst(trimmed);
    if (!ast) return false;
    if (edXmlToPlaintext(trimmed).length > 0) return true;
    // Allow media-only XML documents (images, files, videos)
    return /<(?:image|file|video|web-snippet|math)\b/i.test(trimmed);
  }
  return trimmed.length > 0;
}
