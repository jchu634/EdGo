// Structured EditorBlock representation, Markdown <-> EditorBlock[] codec,
// and direct 1-hop EditorBlock[] -> XmlElementNode AST builder for live preview.

import {
  buildParagraphNodesFromLines,
  parseCodeFenceFlags,
  parseMarkdownBlocksToXmlNodes,
  pushBlockXmlNode,
} from "@/src/lib/document/markdownToXml";
import {
  ADMONITION_TO_CALLOUT,
  CALLOUT_TO_ADMONITION,
  type EdCalloutType,
  normalizeCodeLanguage,
} from "@/src/lib/document/registries";
import {
  escapeXml,
  extractWebSnippetData,
  findFirstElement,
  serializeWebSnippetXml,
  webSnippetToXmlNode,
  type XmlElementNode,
  type XmlNode,
} from "@/src/lib/document/xmlAst";
import { parseXml } from "@/src/lib/document/xmlParser";
import { formatCodeFence } from "@/src/lib/document/xmlToMarkdown";

export function sanitizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(?:https?:|mailto:)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function sanitizeVideoUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /^https:\/\/([^/?#\s]+)(?:[/?#][^\s]*)?$/i.exec(trimmed);
  if (!match) return null;
  const host = match[1];
  if (
    !host ||
    host.startsWith(".") ||
    host.endsWith(".") ||
    host.includes("..")
  ) {
    return null;
  }
  return trimmed;
}

export type EditorBlock =
  | { id: string; kind: "rich"; markdown: string }
  | { id: string; kind: "quote"; markdown: string }
  | {
      id: string;
      kind: "callout";
      calloutType: EdCalloutType;
      markdown: string;
    }
  | {
      id: string;
      kind: "codeblock";
      language: string;
      code: string;
      runnable: boolean;
      lineNumbers: boolean;
    }
  | {
      id: string;
      kind: "websnippet";
      html: string;
      css: string;
      js: string;
      attrs?: Record<string, string>;
    }
  | {
      id: string;
      kind: "video";
      src: string;
      width?: string;
      height?: string;
    }
  | {
      id: string;
      kind: "image";
      src: string;
      alt?: string;
      width?: string;
      height?: string;
      rawXml: string;
    }
  | { id: string; kind: "math"; latex: string }
  | { id: string; kind: "passthrough"; rawXml: string };

let nextBlockSeq = 1;
export function createBlockId(prefix = "blk"): string {
  nextBlockSeq += 1;
  return `${prefix}-${nextBlockSeq}`;
}

const PASSTHROUGH_BLOCK_RE = /^<(?:figure|file|iframe|table)\b[\s\S]*>$/i;
const VIDEO_BLOCK_RE = /^<(?:video|figure)\b[\s\S]*>$/i;
const IMAGE_BLOCK_RE = /^<(?:image|figure)\b[\s\S]*>$/i;
const CODE_FENCE_OPEN_RE = /^(`{3,})([^\s`]*)\s*$/;

function isClosingFence(trimmedLine: string, fenceLen: number): boolean {
  if (trimmedLine.length < fenceLen) return false;
  for (let i = 0; i < trimmedLine.length; i++) {
    if (trimmedLine.charCodeAt(i) !== 96) return false;
  }
  return true;
}

/**
 * Sound pre-check for LaTeX expressions that are guaranteed syntactically
 * incomplete or broken (unbalanced unescaped braces, trailing lone backslash,
 * unmatched \left/\right, or unmatched \begin/\end environments).
 * Never rejects valid LaTeX; catches mid-typing broken input before RaTeX
 * renders a `$$...$$` fallback string.
 */
export function isLikelyBrokenLatex(latex: string): boolean {
  const s = latex.trim();
  if (!s) return false;

  let braceDepth = 0;
  let leftRightDepth = 0;
  const envStack: string[] = [];

  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "\\") {
      if (i + 1 >= s.length) {
        return true;
      }
      const next = s[i + 1];
      if (/[A-Za-z]/.test(next)) {
        let j = i + 1;
        while (j < s.length && /[A-Za-z]/.test(s[j])) {
          j += 1;
        }
        const cmd = s.slice(i + 1, j);
        if (cmd === "left") {
          leftRightDepth += 1;
        } else if (cmd === "right") {
          leftRightDepth -= 1;
          if (leftRightDepth < 0) return true;
        } else if (cmd === "begin" || cmd === "end") {
          const envMatch = /^\s*\{([^{}]+)\}/.exec(s.slice(j));
          if (!envMatch) return true;
          const envName = envMatch[1].trim();
          if (cmd === "begin") {
            envStack.push(envName);
          } else {
            const top = envStack.pop();
            if (top !== envName) return true;
          }
          i = j + envMatch[0].length;
          continue;
        }
        i = j;
        continue;
      }
      i += 2;
      continue;
    }

    if (ch === "{") {
      braceDepth += 1;
    } else if (ch === "}") {
      braceDepth -= 1;
      if (braceDepth < 0) return true;
    }
    i += 1;
  }

  return braceDepth !== 0 || leftRightDepth !== 0 || envStack.length > 0;
}

export function parseMarkdownToEditorBlocks(markdown: string): EditorBlock[] {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: EditorBlock[] = [];
  let richLines: string[] = [];

  const flushRich = () => {
    while (richLines.length > 0 && richLines[0].trim() === "") {
      richLines.shift();
    }
    while (
      richLines.length > 0 &&
      richLines[richLines.length - 1].trim() === ""
    ) {
      richLines.pop();
    }
    if (richLines.length > 0) {
      blocks.push({
        id: createBlockId("rich"),
        kind: "rich",
        markdown: richLines.join("\n"),
      });
    }
    richLines = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Editable <web-snippet ...>...</web-snippet> block (single-line or multi-line)
    if (/^<web-snippet\b/i.test(trimmed)) {
      flushRich();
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
      const rawWebXml = wsLines.join("\n").trim();
      const ast = parseXml(rawWebXml);
      const wsNode = findFirstElement(ast, "web-snippet");
      if (wsNode) {
        const data = extractWebSnippetData(wsNode);
        blocks.push({
          id: createBlockId("websnippet"),
          kind: "websnippet",
          html: data.html,
          css: data.css,
          js: data.js,
          ...(data.attrs ? { attrs: data.attrs } : {}),
        });
      } else {
        blocks.push({
          id: createBlockId("websnippet"),
          kind: "websnippet",
          html: "",
          css: "",
          js: "",
        });
      }
      continue;
    }

    // Standalone <video .../> block (or <figure><video .../></figure>)
    if (VIDEO_BLOCK_RE.test(trimmed) && /<video\b/i.test(trimmed)) {
      const ast = parseXml(trimmed);
      const videoNode = findFirstElement(ast, "video");
      if (videoNode?.attrs.src) {
        flushRich();
        blocks.push({
          id: createBlockId("video"),
          kind: "video",
          src: videoNode.attrs.src,
          ...(videoNode.attrs.width ? { width: videoNode.attrs.width } : {}),
          ...(videoNode.attrs.height ? { height: videoNode.attrs.height } : {}),
        });
        i += 1;
        continue;
      }
    }

    // Standalone <image .../> or <figure><image .../></figure> block
    if (IMAGE_BLOCK_RE.test(trimmed) && /<image\b/i.test(trimmed)) {
      const ast = parseXml(trimmed);
      const imgNode = findFirstElement(ast, "image");
      if (imgNode?.attrs.src) {
        flushRich();
        blocks.push({
          id: createBlockId("image"),
          kind: "image",
          src: imgNode.attrs.src,
          ...(imgNode.attrs.alt !== undefined
            ? { alt: imgNode.attrs.alt }
            : {}),
          ...(imgNode.attrs.width ? { width: imgNode.attrs.width } : {}),
          ...(imgNode.attrs.height ? { height: imgNode.attrs.height } : {}),
          rawXml: trimmed,
        });
        i += 1;
        continue;
      }
    }

    // Preserved raw XML attachment block on its own line
    if (PASSTHROUGH_BLOCK_RE.test(trimmed)) {
      flushRich();
      blocks.push({
        id: createBlockId("media"),
        kind: "passthrough",
        rawXml: trimmed,
      });
      i += 1;
      continue;
    }

    // Dynamic 3+ backtick fenced code block: ```lang[~rl] ... ```
    const fenceMatch = CODE_FENCE_OPEN_RE.exec(trimmed);
    if (fenceMatch) {
      flushRich();
      const fenceLen = fenceMatch[1].length;
      const { lang, runnable, lineNumbers } = parseCodeFenceFlags(
        fenceMatch[2] ?? "",
      );
      const language = normalizeCodeLanguage(lang);
      i += 1;
      const codeLines: string[] = [];
      while (i < lines.length && !isClosingFence(lines[i].trim(), fenceLen)) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && isClosingFence(lines[i].trim(), fenceLen)) {
        i += 1;
      }
      blocks.push({
        id: createBlockId("code"),
        kind: "codeblock",
        language,
        code: codeLines.join("\n"),
        runnable,
        lineNumbers,
      });
      continue;
    }

    // Display math block: $$latex$$ or multi-line $$ ... $$
    if (trimmed.startsWith("$$")) {
      const singleLineMatch = /^\$\$(.+?)\$\$\s*$/.exec(trimmed);
      if (singleLineMatch && singleLineMatch[1].trim().length > 0) {
        flushRich();
        blocks.push({
          id: createBlockId("math"),
          kind: "math",
          latex: singleLineMatch[1].trim(),
        });
        i += 1;
        continue;
      }
      flushRich();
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
        blocks.push({
          id: createBlockId("math"),
          kind: "math",
          latex,
        });
      }
      continue;
    }

    // Legacy fenced callout: :::info ... :::
    const containerMatch = /^:::(info|warning|success|error)\s*$/i.exec(
      trimmed,
    );
    if (containerMatch) {
      flushRich();
      const calloutType = containerMatch[1].toLowerCase() as EdCalloutType;
      i += 1;
      const bodyLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== ":::") {
        bodyLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim() === ":::") {
        i += 1;
      }
      blocks.push({
        id: createBlockId("callout"),
        kind: "callout",
        calloutType,
        markdown: bodyLines.join("\n").trim(),
      });
      continue;
    }

    // Legacy fenced spoiler: :::spoiler ... ::: -> convert to inline ||...|| in rich block
    if (/^:::spoiler\s*$/i.test(trimmed)) {
      i += 1;
      const bodyLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== ":::") {
        bodyLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim() === ":::") {
        i += 1;
      }
      for (const bl of bodyLines) {
        richLines.push(bl.trim() ? `||${bl.trim()}||` : "");
      }
      continue;
    }

    // Legacy >! spoiler lines -> convert to ||...|| in rich block
    if (/^>!\s?/.test(trimmed)) {
      const inner = trimmed.replace(/^>!\s?/, "").trim();
      if (inner) richLines.push(`||${inner}||`);
      i += 1;
      continue;
    }

    // Blockquote or GitHub Admonition callout: > [!NOTE] ... or > text
    if (/^>\s?/.test(trimmed)) {
      flushRich();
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
        blocks.push({
          id: createBlockId("callout"),
          kind: "callout",
          calloutType,
          markdown: quoteLines.slice(1).join("\n").trim(),
        });
      } else {
        blocks.push({
          id: createBlockId("quote"),
          kind: "quote",
          markdown: quoteLines.join("\n").trim(),
        });
      }
      continue;
    }

    richLines.push(line);
    i += 1;
  }

  flushRich();

  if (blocks.length === 0) {
    return [{ id: createBlockId("rich"), kind: "rich", markdown: "" }];
  }
  return blocks;
}

export function serializeEditorBlocksToMarkdown(
  blocks: readonly EditorBlock[],
): string {
  const parts: string[] = [];

  for (const block of blocks) {
    switch (block.kind) {
      case "rich": {
        const trimmed = block.markdown.trim();
        if (trimmed.length > 0) {
          parts.push(block.markdown.replace(/^\n+|\n+$/g, ""));
        }
        break;
      }
      case "quote": {
        const body = block.markdown.replace(/^\n+|\n+$/g, "");
        if (body.length > 0) {
          parts.push(
            body
              .split("\n")
              .map((l) => (l.length > 0 ? `> ${l}` : ">"))
              .join("\n"),
          );
        }
        break;
      }
      case "callout": {
        const admonition = CALLOUT_TO_ADMONITION[block.calloutType] ?? "NOTE";
        const body = block.markdown.replace(/^\n+|\n+$/g, "");
        if (body.length > 0) {
          const quoted = body
            .split("\n")
            .map((l) => (l.length > 0 ? `> ${l}` : ">"))
            .join("\n");
          parts.push(`> [!${admonition}]\n${quoted}`);
        }
        break;
      }
      case "codeblock": {
        const lang = normalizeCodeLanguage(block.language);
        const flags =
          (block.runnable ? "r" : "") + (block.lineNumbers ? "l" : "");
        const info = flags ? `${lang || "txt"}~${flags}` : lang;
        parts.push(formatCodeFence(block.code, info));
        break;
      }
      case "websnippet": {
        parts.push(
          serializeWebSnippetXml({
            html: block.html,
            css: block.css,
            js: block.js,
            attrs: block.attrs,
          }),
        );
        break;
      }
      case "video": {
        const src = block.src.trim();
        if (src.length > 0) {
          const widthAttr = block.width
            ? ` width="${escapeXml(block.width)}"`
            : "";
          const heightAttr = block.height
            ? ` height="${escapeXml(block.height)}"`
            : "";
          parts.push(
            `<video src="${escapeXml(src)}"${widthAttr}${heightAttr}/>`,
          );
        }
        break;
      }
      case "image": {
        const raw = block.rawXml.trim();
        if (raw.length > 0) {
          parts.push(raw);
        }
        break;
      }
      case "math": {
        const latex = block.latex.trim();
        if (latex.length > 0) {
          parts.push(
            latex.includes("\n") ? `$$\n${latex}\n$$` : `$$${latex}$$`,
          );
        }
        break;
      }
      case "passthrough": {
        const raw = block.rawXml.trim();
        if (raw.length > 0) {
          parts.push(raw);
        }
        break;
      }
    }
  }

  return parts.join("\n\n");
}

/**
 * Direct 1-hop `EditorBlock[] -> XmlElementNode` compiler for live preview.
 * Avoids intermediate Markdown serialization -> XML string -> XML re-parse hops.
 */
export function editorBlocksToXmlAst(
  blocks: readonly EditorBlock[],
): XmlElementNode {
  const children: XmlNode[] = [];

  for (const block of blocks) {
    switch (block.kind) {
      case "rich": {
        const trimmed = block.markdown.trim();
        if (trimmed.length > 0) {
          const parsed = parseMarkdownBlocksToXmlNodes(
            block.markdown.replace(/^\n+|\n+$/g, ""),
          );
          for (const node of parsed) {
            pushBlockXmlNode(children, node);
          }
        }
        break;
      }
      case "quote": {
        const body = block.markdown.replace(/^\n+|\n+$/g, "");
        if (body.length > 0) {
          children.push({
            type: "element",
            tag: "blockquote",
            attrs: {},
            children: buildParagraphNodesFromLines(body.split("\n")),
          });
        }
        break;
      }
      case "callout": {
        const body = block.markdown.replace(/^\n+|\n+$/g, "");
        if (body.length > 0) {
          children.push({
            type: "element",
            tag: "callout",
            attrs: { type: block.calloutType },
            children: buildParagraphNodesFromLines(body.split("\n")),
          });
        }
        break;
      }
      case "codeblock": {
        const lang = normalizeCodeLanguage(block.language);
        if (lang.length > 0 || block.runnable || block.lineNumbers) {
          const attrs: Record<string, string> = {
            language: lang || "txt",
            runnable: block.runnable ? "true" : "false",
          };
          if (block.lineNumbers) {
            attrs["line-numbers"] = "true";
          }
          children.push({
            type: "element",
            tag: "snippet",
            attrs,
            children: [
              {
                type: "element",
                tag: "snippet-file",
                attrs: { id: "code" },
                children: block.code
                  ? [{ type: "text", value: block.code }]
                  : [],
              },
            ],
          });
        } else {
          children.push({
            type: "element",
            tag: "pre",
            attrs: {},
            children: block.code ? [{ type: "text", value: block.code }] : [],
          });
        }
        break;
      }
      case "websnippet": {
        children.push(
          webSnippetToXmlNode({
            html: block.html,
            css: block.css,
            js: block.js,
            attrs: block.attrs,
          }),
        );
        break;
      }
      case "video": {
        const src = block.src.trim();
        if (src.length > 0) {
          const attrs: Record<string, string> = { src };
          if (block.width) attrs.width = block.width;
          if (block.height) attrs.height = block.height;
          children.push({
            type: "element",
            tag: "video",
            attrs,
            children: [],
            selfClosing: true,
          });
        }
        break;
      }
      case "image": {
        const raw = block.rawXml.trim();
        if (raw.length > 0) {
          const ast = parseXml(raw);
          if (ast) {
            if (ast.tag === "document") {
              children.push(...ast.children);
            } else {
              children.push(ast);
            }
          }
        }
        break;
      }
      case "math": {
        const latex = block.latex.trim();
        if (latex.length > 0) {
          children.push({
            type: "element",
            tag: "math",
            attrs: {},
            children: [{ type: "text", value: latex }],
          });
        }
        break;
      }
      case "passthrough": {
        const raw = block.rawXml.trim();
        if (raw.length > 0) {
          const ast = parseXml(raw);
          if (ast) {
            if (ast.tag === "document") {
              children.push(...ast.children);
            } else {
              children.push(ast);
            }
          }
        }
        break;
      }
    }
  }

  return {
    type: "document",
    tag: "document",
    attrs: { version: "2.0" },
    children,
  };
}
