/**
 * In-memory LRU cache for parsed `XmlNode` ASTs.
 *
 * SQLite `thread_details` helpers live in `@/src/lib/effect/threadDetailDb`
 * and may only be used by `ThreadStore`.
 */
import type { XmlNode } from "@/src/lib/document/xmlAst";

export const MAX_CACHED_XML_THREADS = 20;

// ---------------------------------------------------------------------------
// In-memory LRU cache for parsed XmlNode ASTs (zero disk / MMKV footprint)

const xmlCache = new Map<string, Map<string, XmlNode>>();

function makeThreadCacheKey(courseId: number, threadNumber: number): string {
  return `${courseId}:${threadNumber}`;
}

function touchXmlThreadEntry(
  cacheKey: string,
  entry: Map<string, XmlNode>,
): void {
  xmlCache.delete(cacheKey);
  xmlCache.set(cacheKey, entry);
  while (xmlCache.size > MAX_CACHED_XML_THREADS) {
    const oldestKey = xmlCache.keys().next().value;
    if (oldestKey === undefined) break;
    xmlCache.delete(oldestKey);
  }
}

export function getCachedParsedXmlMap(
  courseId: number,
  threadNumber: number,
): Map<string, XmlNode> | null {
  const cacheKey = makeThreadCacheKey(courseId, threadNumber);
  const existing = xmlCache.get(cacheKey);
  if (!existing) return null;
  touchXmlThreadEntry(cacheKey, existing);
  return new Map(existing);
}

export function getCachedParsedXml(
  courseId: number,
  threadNumber: number,
  xmlKey: string,
): XmlNode | null {
  const cacheKey = makeThreadCacheKey(courseId, threadNumber);
  const existing = xmlCache.get(cacheKey);
  if (!existing) return null;
  touchXmlThreadEntry(cacheKey, existing);
  return existing.get(xmlKey) ?? null;
}

export function cacheParsedXml(
  courseId: number,
  threadNumber: number,
  xmlKey: string,
  node: XmlNode,
): void {
  const cacheKey = makeThreadCacheKey(courseId, threadNumber);
  const entry = xmlCache.get(cacheKey) ?? new Map<string, XmlNode>();
  entry.set(xmlKey, node);
  touchXmlThreadEntry(cacheKey, entry);
}

export function setCachedParsedXmlMap(
  courseId: number,
  threadNumber: number,
  nodes: ReadonlyMap<string, XmlNode>,
): void {
  const cacheKey = makeThreadCacheKey(courseId, threadNumber);
  touchXmlThreadEntry(cacheKey, new Map(nodes));
}

export function clearParsedXmlCache(): void {
  xmlCache.clear();
}

export function getParsedXmlCacheSize(): number {
  return xmlCache.size;
}
