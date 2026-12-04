import { and, eq, sql } from "drizzle-orm";
import { Schema } from "effect";
import { threadDetailsTable } from "@/src/db/schema";
import type { XmlNode } from "@/src/lib/renderXML";
import { ThreadDetailResponse } from "@/src/lib/schema";
import type { Db } from "@/src/providers/dbProvider";

export type ThreadDetailResponseT = Schema.Schema.Type<
  typeof ThreadDetailResponse
>;

export const MAX_CACHED_THREAD_DETAILS = 100;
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

// ---------------------------------------------------------------------------
// SQLite thread_details store (bounded LRU)

export async function touchThreadDetailAccess(
  db: Db,
  threadId: number,
  now = Date.now(),
): Promise<void> {
  await db
    .update(threadDetailsTable)
    .set({ lastAccessedAt: now })
    .where(eq(threadDetailsTable.threadId, threadId));
}

export async function evictStaleThreadDetails(
  db: Db,
  maxEntries = MAX_CACHED_THREAD_DETAILS,
): Promise<void> {
  await db.delete(threadDetailsTable).where(
    sql`${threadDetailsTable.threadId} NOT IN (
      SELECT ${threadDetailsTable.threadId}
      FROM ${threadDetailsTable}
      ORDER BY ${threadDetailsTable.lastAccessedAt} DESC, ${threadDetailsTable.threadId} DESC
      LIMIT ${maxEntries}
    )`,
  );
}

export async function getCachedThreadDetailFromDb(
  db: Db,
  courseId: number,
  threadNumber: number,
  options?: { now?: number; touch?: boolean },
): Promise<ThreadDetailResponseT | null> {
  const rows = await db
    .select()
    .from(threadDetailsTable)
    .where(
      and(
        eq(threadDetailsTable.courseId, courseId),
        eq(threadDetailsTable.threadNumber, threadNumber),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  try {
    const raw: unknown = {
      thread: JSON.parse(row.detailJson),
      users: JSON.parse(row.usersJson),
    };
    const decoded = Schema.decodeUnknownSync(ThreadDetailResponse)(raw);
    if (options?.touch !== false) {
      await touchThreadDetailAccess(db, row.threadId, options?.now);
    }
    return decoded;
  } catch {
    await db
      .delete(threadDetailsTable)
      .where(eq(threadDetailsTable.threadId, row.threadId));
    return null;
  }
}

export async function upsertThreadDetailInDb(
  db: Db,
  courseId: number,
  threadNumber: number,
  data: ThreadDetailResponseT,
  options?: { now?: number; maxEntries?: number },
): Promise<void> {
  const now = options?.now ?? Date.now();
  const maxEntries = options?.maxEntries ?? MAX_CACHED_THREAD_DETAILS;
  const detailJson = JSON.stringify(data.thread);
  const usersJson = JSON.stringify(data.users);

  await db
    .insert(threadDetailsTable)
    .values({
      threadId: data.thread.id,
      courseId,
      threadNumber,
      detailJson,
      usersJson,
      cachedAt: now,
      lastAccessedAt: now,
    })
    .onConflictDoUpdate({
      target: threadDetailsTable.threadId,
      set: {
        courseId,
        threadNumber,
        detailJson,
        usersJson,
        cachedAt: now,
        lastAccessedAt: now,
      },
    });

  await evictStaleThreadDetails(db, maxEntries);
}

export async function clearThreadDetailsCache(db: Db): Promise<void> {
  clearParsedXmlCache();
  await db.delete(threadDetailsTable);
}
