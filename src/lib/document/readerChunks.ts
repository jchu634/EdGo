// AST-based reader chunk splitting and GFM flavor detection.
// Eliminates Markdown title smuggling ("ed-file" / "ed-video:WxH") and regex
// flavor checks by inspecting XmlNode trees directly.

import {
  isNestedListOnlyItem,
  unwrapWrapperList,
  type XmlElementNode,
  type XmlNode,
} from "@/src/lib/document/xmlAst";

export type ReaderDocumentChunk =
  | { kind: "markdown"; key: string; node: XmlNode }
  | { kind: "spoiler"; key: string; node: XmlElementNode }
  | { kind: "callout"; key: string; node: XmlElementNode }
  | { kind: "blockquote"; key: string; node: XmlElementNode }
  | { kind: "indented"; key: string; node: XmlElementNode }
  | { kind: "web-snippet"; key: string; node: XmlElementNode }
  | { kind: "file"; key: string; node: XmlElementNode }
  | { kind: "video"; key: string; node: XmlElementNode };

type EmbeddedMediaKind = "web-snippet" | "file" | "video";

const EMBEDDED_MEDIA_TAGS = new Set<string>(["web-snippet", "file", "video"]);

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

function isEmbeddedMediaContainerTag(tag: string): boolean {
  return tag === "figure" || tag === "paragraph" || tag === "p";
}

function hasEmbeddedMediaChunk(el: XmlElementNode): boolean {
  if (!isEmbeddedMediaContainerTag(el.tag)) return false;
  return el.children.some(
    (c) =>
      c.type === "element" &&
      (EMBEDDED_MEDIA_TAGS.has(c.tag) ||
        (c.tag === "figure" && hasEmbeddedMediaChunk(c))),
  );
}

function splitWrapperAroundEmbeddedMedia(
  el: XmlElementNode,
): Array<{ kind: "node" | EmbeddedMediaKind; node: XmlElementNode }> {
  const parts: Array<{
    kind: "node" | EmbeddedMediaKind;
    node: XmlElementNode;
  }> = [];
  let inlineBuf: XmlNode[] = [];

  const flushInline = () => {
    const hasMeaningful = inlineBuf.some(
      (n) => n.type !== "text" || n.value.trim().length > 0,
    );
    if (hasMeaningful) {
      parts.push({
        kind: "node",
        node: { ...el, children: inlineBuf },
      });
    }
    inlineBuf = [];
  };

  for (const child of el.children) {
    if (child.type === "element" && EMBEDDED_MEDIA_TAGS.has(child.tag)) {
      flushInline();
      parts.push({ kind: child.tag as EmbeddedMediaKind, node: child });
    } else if (
      child.type === "element" &&
      child.tag === "figure" &&
      hasEmbeddedMediaChunk(child)
    ) {
      flushInline();
      parts.push(...splitWrapperAroundEmbeddedMedia(child));
    } else {
      inlineBuf.push(child);
    }
  }
  flushInline();
  return parts;
}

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
 * Unwraps degenerate single-item wrapper lists, then checks if a `<list>` starts
 * with one or more nested-list-only `<list-item>`s before any normal item.
 * CommonMark ignores 2-space leading indentation at depth 0, so splitting those
 * leading nested lists into `"indented"` chunks preserves upstream Ed's
 * indentation (e.g. sub-bullets continuing immediately after a blockquote).
 */
function splitListWithLeadingIndentedItems(
  listNode: XmlElementNode,
): Array<{ kind: "indented" | "list"; node: XmlElementNode }> | null {
  let effective = listNode;
  let unwrapped = unwrapWrapperList(effective);
  while (unwrapped) {
    effective = unwrapped;
    unwrapped = unwrapWrapperList(effective);
  }

  const itemChildren = effective.children.filter(
    (c): c is XmlElementNode =>
      c.type === "element" && (c.tag === "list-item" || c.tag === "li"),
  );
  if (itemChildren.length === 0 || !isNestedListOnlyItem(itemChildren[0])) {
    return null;
  }

  const result: Array<{ kind: "indented" | "list"; node: XmlElementNode }> = [];
  let idx = 0;
  while (idx < itemChildren.length && isNestedListOnlyItem(itemChildren[idx])) {
    for (const nested of itemChildren[idx].children) {
      if (nested.type === "element" && nested.tag === "list") {
        result.push({ kind: "indented", node: nested });
      }
    }
    idx += 1;
  }
  if (idx < itemChildren.length) {
    result.push({
      kind: "list",
      node: {
        ...effective,
        children: itemChildren.slice(idx),
      },
    });
  }
  return result.length > 0 ? result : null;
}

/**
 * Splits a `<document>` (or direct special container/media element) into typed
 * reader chunks so `MarkdownContent` renders native `<SpoilerText>`, callout
 * cards, blockquotes, leading indented sub-lists, `<WebSnippetComponent>`,
 * `<FileComponent>`, and `<VideoComponent>` directly from the AST while all
 * prose/lists/code/math/images render through `EnrichedMarkdownText`.
 */
export function splitDocumentIntoReaderChunks(
  node: XmlNode,
): ReaderDocumentChunk[] {
  if (node.type === "element" && node.tag === "spoiler") {
    return [{ kind: "spoiler", key: "spoiler-root", node }];
  }
  if (node.type === "element" && node.tag === "callout") {
    return [{ kind: "callout", key: "callout-root", node }];
  }
  if (node.type === "element" && node.tag === "blockquote") {
    return [{ kind: "blockquote", key: "blockquote-root", node }];
  }
  if (node.type === "element" && node.tag === "web-snippet") {
    return [{ kind: "web-snippet", key: "web-snippet-root", node }];
  }
  if (node.type === "element" && node.tag === "file") {
    return [{ kind: "file", key: "file-root", node }];
  }
  if (node.type === "element" && node.tag === "video") {
    return [{ kind: "video", key: "video-root", node }];
  }
  if (node.type === "element" && hasEmbeddedMediaChunk(node)) {
    return splitWrapperAroundEmbeddedMedia(node).map((part, idx) =>
      part.kind === "node"
        ? { kind: "markdown", key: `md-${idx}`, node: part.node }
        : { kind: part.kind, key: `${part.kind}-${idx}`, node: part.node },
    );
  }
  if (node.type === "element" && node.tag === "list") {
    const splitList = splitListWithLeadingIndentedItems(node);
    if (splitList) {
      return splitList.map((part, idx) =>
        part.kind === "indented"
          ? { kind: "indented", key: `indented-${idx}`, node: part.node }
          : { kind: "markdown", key: `md-${idx}`, node: part.node },
      );
    }
    return [{ kind: "markdown", key: "md-root", node }];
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
      (child.tag === "spoiler" ||
        child.tag === "callout" ||
        child.tag === "blockquote" ||
        EMBEDDED_MEDIA_TAGS.has(child.tag) ||
        hasEmbeddedMediaChunk(child) ||
        (child.tag === "list" &&
          splitListWithLeadingIndentedItems(child) !== null)),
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
    } else if (child.type === "element" && child.tag === "blockquote") {
      flush();
      chunks.push({
        kind: "blockquote",
        key: `blockquote-${chunks.length}`,
        node: child,
      });
    } else if (child.type === "element" && EMBEDDED_MEDIA_TAGS.has(child.tag)) {
      flush();
      const kind = child.tag as EmbeddedMediaKind;
      chunks.push({
        kind,
        key: `${kind}-${chunks.length}`,
        node: child,
      });
    } else if (child.type === "element" && hasEmbeddedMediaChunk(child)) {
      for (const part of splitWrapperAroundEmbeddedMedia(child)) {
        if (part.kind === "node") {
          buffer.push(part.node);
        } else {
          flush();
          chunks.push({
            kind: part.kind,
            key: `${part.kind}-${chunks.length}`,
            node: part.node,
          });
        }
      }
    } else if (child.type === "element" && child.tag === "list") {
      const splitList = splitListWithLeadingIndentedItems(child);
      if (splitList) {
        for (const part of splitList) {
          if (part.kind === "indented") {
            flush();
            chunks.push({
              kind: "indented",
              key: `indented-${chunks.length}`,
              node: part.node,
            });
          } else {
            buffer.push(part.node);
          }
        }
      } else {
        buffer.push(child);
      }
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

const GFM_BLOCK_TAGS = new Set([
  "pre",
  "codeblock",
  "snippet",
  "table",
  "image",
  "callout",
]);

const INLINE_MATH_CONTEXT_TAGS = new Set([
  "paragraph",
  "p",
  "heading",
  "bold",
  "b",
  "italic",
  "i",
  "underline",
  "u",
  "strikethrough",
  "s",
  "del",
  "link",
  "td",
  "th",
]);

function walkNeedsGfm(node: XmlNode, inInlineContainer: boolean): boolean {
  if (node.type === "text") return false;
  if (GFM_BLOCK_TAGS.has(node.tag)) return true;
  if (node.tag === "math" && !inInlineContainer) return true;

  const childIsInline =
    inInlineContainer || INLINE_MATH_CONTEXT_TAGS.has(node.tag);
  for (const child of node.children) {
    if (walkNeedsGfm(child, childIsInline)) return true;
  }
  return false;
}

/**
 * AST-based GFM flavor check: selects `"github"` flavor only when the AST
 * contains block-slot or GFM constructs (code blocks, tables, images,
 * callouts, or display-level math), allowing plain prose/lists/inline math
 * to render via CommonMark's lightweight single TextView.
 */
export function needsGfmFlavor(node: XmlNode): boolean {
  return walkNeedsGfm(node, false);
}
