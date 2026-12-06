// Pure Document AST types and XML serialization helpers.
// Must remain free of React, React Native, and UI component imports.

export interface XmlTextNode {
  type: "text";
  value: string;
}

export interface XmlElementNode {
  type: "element" | "document";
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  selfClosing?: boolean;
}

export type XmlNode = XmlTextNode | XmlElementNode;

export interface RenderXmlContext {
  courseId?: number;
  maxThreadNumber?: number;
}

export type TextSegment =
  | { kind: "text"; text: string }
  | { kind: "thread-ref"; text: string; threadNumber: number }
  | { kind: "email"; text: string; email: string }
  | { kind: "link"; text: string; url: string };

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

export function isXmlNode(val: unknown): val is XmlNode {
  if (!val || typeof val !== "object") return false;
  const obj = val as Record<string, unknown>;
  if (obj.type === "text" && typeof obj.value === "string") return true;
  if (
    (obj.type === "element" || obj.type === "document") &&
    typeof obj.tag === "string" &&
    Array.isArray(obj.children)
  ) {
    return true;
  }
  return false;
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const XML_ENTITY_RE = /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g;

export function unescapeXml(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(XML_ENTITY_RE, (match, entity: string) => {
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
          return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : match;
        }
        if (entity.startsWith("#")) {
          const code = Number.parseInt(entity.slice(1), 10);
          return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : match;
        }
        return match;
      }
    }
  });
}

export function serializeXmlNode(node: XmlNode): string {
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

export function extractRawText(
  nodes: readonly XmlNode[],
  options?: { breakAsNewline?: boolean },
): string {
  const breakAsNewline = options?.breakAsNewline ?? false;
  let out = "";
  for (const n of nodes) {
    if (n.type === "text") {
      out += n.value;
    } else if (breakAsNewline && (n.tag === "br" || n.tag === "break")) {
      out += "\n";
    } else {
      out += extractRawText(n.children, options);
    }
  }
  return out;
}

export function findFirstElement(
  node: XmlElementNode | null,
  tag: string,
): XmlElementNode | null {
  if (!node) return null;
  if (node.tag === tag) return node;
  for (const child of node.children) {
    if (child.type === "element" || child.type === "document") {
      const found = findFirstElement(child, tag);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Unwraps nested `<document><document>...</document></document>` wrappers
 * (ignoring surrounding whitespace-only text nodes) into a single normalized
 * `type: "document"` root element.
 */
export function unwrapDoubleDocumentRoot(node: XmlElementNode): XmlElementNode {
  let current = node;
  while (current.type === "document" || current.tag === "document") {
    const meaningful = current.children.filter(
      (c) => c.type !== "text" || c.value.trim().length > 0,
    );
    if (
      meaningful.length === 1 &&
      meaningful[0].type !== "text" &&
      (meaningful[0].type === "document" || meaningful[0].tag === "document")
    ) {
      current = meaningful[0];
    } else {
      break;
    }
  }
  if (current.tag === "document" && current.type !== "document") {
    return { ...current, type: "document" };
  }
  return current;
}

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

export function webSnippetToXmlNode(data: WebSnippetData): XmlElementNode {
  const attrs =
    data.attrs && Object.keys(data.attrs).length > 0
      ? { ...data.attrs }
      : { ...DEFAULT_WEB_SNIPPET_ATTRS };

  return {
    type: "element",
    tag: "web-snippet",
    attrs,
    children: [
      {
        type: "element",
        tag: "web-snippet-file",
        attrs: { language: "html" },
        children: data.html ? [{ type: "text", value: data.html }] : [],
      },
      {
        type: "element",
        tag: "web-snippet-file",
        attrs: { language: "css" },
        children: data.css ? [{ type: "text", value: data.css }] : [],
      },
      {
        type: "element",
        tag: "web-snippet-file",
        attrs: { language: "js" },
        children: data.js ? [{ type: "text", value: data.js }] : [],
      },
    ],
  };
}

export function serializeWebSnippetXml(data: WebSnippetData): string {
  return serializeXmlNode(webSnippetToXmlNode(data));
}

export function unwrapWrapperList(node: XmlElementNode): XmlElementNode | null {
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

export function isNestedListOnlyItem(item: XmlElementNode): boolean {
  const nonEmptyChildren = item.children.filter(
    (c) => c.type !== "text" || c.value.trim().length > 0,
  );
  return (
    nonEmptyChildren.length > 0 &&
    nonEmptyChildren.every((c) => c.type === "element" && c.tag === "list")
  );
}
