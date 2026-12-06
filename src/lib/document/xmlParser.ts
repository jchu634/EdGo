// Single XML parser boundary for EdGo.
// Only this module parses raw XML strings into XmlElementNode ASTs.
//
// Benchmark decision (docs/baselines.md, Transition 6b):
// Even unoptimized pure-JS parsing outperformed the legacy native XML parser on
// real Hermes hardware for single posts (0.20 ms vs 0.68 ms) and 25-comment
// threads (1.62 ms vs 1.70 ms). This tightened single-pass scanner eliminates
// whole-string copies, per-attribute regex iterators, and unnecessary entity
// decoding passes while normalizing double <document> roots in one place.

import {
  unescapeXml,
  unwrapDoubleDocumentRoot,
  type XmlElementNode,
} from "@/src/lib/document/xmlAst";

const CHAR_TAB = 9;
const CHAR_LF = 10;
const CHAR_CR = 13;
const CHAR_SPACE = 32;
const CHAR_BANG = 33; // !
const CHAR_DQUOTE = 34; // "
const CHAR_SQUOTE = 39; // '
const CHAR_SLASH = 47; // /
const CHAR_LT = 60; // <
const CHAR_EQ = 61; // =
const CHAR_GT = 62; // >
const CHAR_QMARK = 63; // ?

function isWhitespace(code: number): boolean {
  return (
    code === CHAR_SPACE ||
    code === CHAR_TAB ||
    code === CHAR_LF ||
    code === CHAR_CR
  );
}

function skipWhitespace(src: string, pos: number, end: number): number {
  let i = pos;
  while (i < end && isWhitespace(src.charCodeAt(i))) {
    i += 1;
  }
  return i;
}

function parseTagAttributes(
  src: string,
  start: number,
  end: number,
): Record<string, string> {
  const attrs: Record<string, string> = {};
  let i = start;

  while (i < end) {
    i = skipWhitespace(src, i, end);
    if (i >= end) break;

    const nameStart = i;
    while (i < end) {
      const ch = src.charCodeAt(i);
      if (isWhitespace(ch) || ch === CHAR_EQ || ch === CHAR_SLASH) break;
      i += 1;
    }
    if (i === nameStart) {
      i += 1;
      continue;
    }

    const name = src.slice(nameStart, i);
    i = skipWhitespace(src, i, end);

    if (i < end && src.charCodeAt(i) === CHAR_EQ) {
      i = skipWhitespace(src, i + 1, end);
      if (i >= end) {
        attrs[name] = "";
        break;
      }

      const quote = src.charCodeAt(i);
      if (quote === CHAR_DQUOTE || quote === CHAR_SQUOTE) {
        const valStart = i + 1;
        const valEnd = src.indexOf(quote === CHAR_DQUOTE ? '"' : "'", valStart);
        if (valEnd !== -1 && valEnd < end) {
          const raw = src.slice(valStart, valEnd);
          attrs[name] = raw.includes("&") ? unescapeXml(raw) : raw;
          i = valEnd + 1;
        } else {
          const raw = src.slice(valStart, end);
          attrs[name] = raw.includes("&") ? unescapeXml(raw) : raw;
          i = end;
        }
      } else {
        const valStart = i;
        while (i < end && !isWhitespace(src.charCodeAt(i))) {
          i += 1;
        }
        const raw = src.slice(valStart, i);
        attrs[name] = raw.includes("&") ? unescapeXml(raw) : raw;
      }
    } else {
      attrs[name] = "";
    }
  }

  return attrs;
}

/**
 * Parses an Ed Discussion XML string into a normalized `XmlElementNode` AST.
 * Returns `null` when the input is empty or does not contain XML markup.
 */
export function parseXml(xml: string): XmlElementNode | null {
  let len = xml.length;
  let start = 0;
  while (start < len && isWhitespace(xml.charCodeAt(start))) {
    start += 1;
  }
  while (len > start && isWhitespace(xml.charCodeAt(len - 1))) {
    len -= 1;
  }
  if (start >= len || xml.charCodeAt(start) !== CHAR_LT) {
    return null;
  }

  const syntheticRoot: XmlElementNode = {
    type: "document",
    tag: "__root__",
    attrs: {},
    children: [],
  };
  const stack: XmlElementNode[] = [syntheticRoot];
  let i = start;

  while (i < len) {
    const lt = xml.indexOf("<", i);
    if (lt === -1 || lt >= len) {
      const raw = xml.slice(i, len);
      const value = raw.includes("&") ? unescapeXml(raw) : raw;
      if (value.length > 0) {
        stack[stack.length - 1].children.push({ type: "text", value });
      }
      break;
    }

    if (lt > i) {
      const raw = xml.slice(i, lt);
      const value = raw.includes("&") ? unescapeXml(raw) : raw;
      if (value.length > 0) {
        stack[stack.length - 1].children.push({ type: "text", value });
      }
    }

    const nextCode = lt + 1 < len ? xml.charCodeAt(lt + 1) : -1;

    // Special constructs: <!-- comment -->, <![CDATA[ ... ]]>, <!DOCTYPE ...>, <? ... ?>
    if (nextCode === CHAR_BANG) {
      if (xml.startsWith("<!--", lt)) {
        const end = xml.indexOf("-->", lt + 4);
        i = end === -1 || end >= len ? len : end + 3;
        continue;
      }
      if (xml.startsWith("<![CDATA[", lt)) {
        const end = xml.indexOf("]]>", lt + 9);
        const cdataEnd = end === -1 || end >= len ? len : end;
        if (cdataEnd > lt + 9) {
          stack[stack.length - 1].children.push({
            type: "text",
            value: xml.slice(lt + 9, cdataEnd),
          });
        }
        i = end === -1 || end >= len ? len : end + 3;
        continue;
      }
      const end = xml.indexOf(">", lt + 2);
      i = end === -1 || end >= len ? len : end + 1;
      continue;
    }

    if (nextCode === CHAR_QMARK) {
      const end = xml.indexOf("?>", lt + 2);
      i = end === -1 || end >= len ? len : end + 2;
      continue;
    }

    // Find closing '>' outside quoted attribute values
    let gt = -1;
    let quote = 0;
    for (let j = lt + 1; j < len; j++) {
      const ch = xml.charCodeAt(j);
      if (quote !== 0) {
        if (ch === quote) quote = 0;
      } else if (ch === CHAR_DQUOTE || ch === CHAR_SQUOTE) {
        quote = ch;
      } else if (ch === CHAR_GT) {
        gt = j;
        break;
      }
    }

    if (gt === -1) {
      // Unterminated tag — emit remainder as literal text
      const raw = xml.slice(lt, len);
      const value = raw.includes("&") ? unescapeXml(raw) : raw;
      if (value.length > 0) {
        stack[stack.length - 1].children.push({ type: "text", value });
      }
      break;
    }

    const innerStart = skipWhitespace(xml, lt + 1, gt);
    let innerEnd = gt;
    while (
      innerEnd > innerStart &&
      isWhitespace(xml.charCodeAt(innerEnd - 1))
    ) {
      innerEnd -= 1;
    }
    i = gt + 1;

    if (innerStart >= innerEnd) continue;

    // Closing tag </tag>
    if (xml.charCodeAt(innerStart) === CHAR_SLASH) {
      const nameStart = skipWhitespace(xml, innerStart + 1, innerEnd);
      const closeTag = xml.slice(nameStart, innerEnd).toLowerCase();
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].tag === closeTag) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    let bodyEnd = innerEnd;
    let selfClosing = false;
    if (xml.charCodeAt(bodyEnd - 1) === CHAR_SLASH) {
      selfClosing = true;
      bodyEnd -= 1;
      while (
        bodyEnd > innerStart &&
        isWhitespace(xml.charCodeAt(bodyEnd - 1))
      ) {
        bodyEnd -= 1;
      }
    }

    let nameEnd = innerStart;
    while (nameEnd < bodyEnd && !isWhitespace(xml.charCodeAt(nameEnd))) {
      nameEnd += 1;
    }
    const tag = xml.slice(innerStart, nameEnd).toLowerCase();
    if (!tag) continue;

    const attrs =
      nameEnd < bodyEnd ? parseTagAttributes(xml, nameEnd, bodyEnd) : {};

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
  if (docNode) {
    return unwrapDoubleDocumentRoot(docNode);
  }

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
