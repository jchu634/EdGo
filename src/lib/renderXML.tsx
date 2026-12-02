import type React from "react";
import MarkdownContent from "@/src/components/MarkdownContent";

export {
  splitEmails,
  splitLinks,
  splitThreadRefs,
} from "@/src/lib/readerMarkdown";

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

export function renderXmlNode(
  node: XmlNode,
  keyPrefix = "node",
  _listDepth = 1,
  context?: RenderXmlContext,
): React.ReactNode {
  return <MarkdownContent key={keyPrefix} node={node} context={context} />;
}
