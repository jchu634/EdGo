/**
 * SQLite `thread_details` helpers (bounded LRU).
 *
 * These functions write to SQLite and must only be called through `ThreadStore`
 * so every write is serialized behind its semaphore and session-epoch check.
 * Biome's `noRestrictedImports` rule enforces this (see `biome.json`).
 */
import { and, eq, sql } from "drizzle-orm";
import { Schema } from "effect";
import { threadDetailsTable } from "@/src/db/schema";
import { ThreadDetailResponse } from "@/src/lib/schema";
import { clearParsedXmlCache } from "@/src/lib/threadDetailStore";
import type { Db } from "@/src/providers/dbProvider";

export type ThreadDetailResponseT = Schema.Schema.Type<
  typeof ThreadDetailResponse
>;

export const MAX_CACHED_THREAD_DETAILS = 100;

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

export type CachedThreadDetailReadResult =
  | { readonly status: "miss" }
  | { readonly status: "corrupt"; readonly threadId: number }
  | {
      readonly status: "hit";
      readonly threadId: number;
      readonly data: ThreadDetailResponseT;
    };

/**
 * Pure read-only SQLite lookup (safe to run outside `writeSemaphore` in WAL mode).
 * Callers serialize any follow-up `touchThreadDetailAccess` or corrupt-row
 * deletion through `ThreadStore`'s write semaphore.
 */
export async function readCachedThreadDetailFromDb(
  db: Db,
  courseId: number,
  threadNumber: number,
): Promise<CachedThreadDetailReadResult> {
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
  if (!row) return { status: "miss" };

  try {
    const raw: unknown = {
      thread: JSON.parse(row.detailJson),
      users: JSON.parse(row.usersJson),
    };
    const decoded = Schema.decodeUnknownSync(ThreadDetailResponse)(raw);
    return { status: "hit", threadId: row.threadId, data: decoded };
  } catch {
    return { status: "corrupt", threadId: row.threadId };
  }
}

export async function deleteThreadDetailById(
  db: Db,
  threadId: number,
): Promise<void> {
  await db
    .delete(threadDetailsTable)
    .where(eq(threadDetailsTable.threadId, threadId));
}

export async function getCachedThreadDetailFromDb(
  db: Db,
  courseId: number,
  threadNumber: number,
  options?: { now?: number; touch?: boolean },
): Promise<ThreadDetailResponseT | null> {
  const result = await readCachedThreadDetailFromDb(db, courseId, threadNumber);
  if (result.status === "miss") return null;
  if (result.status === "corrupt") {
    await deleteThreadDetailById(db, result.threadId);
    return null;
  }
  if (options?.touch !== false) {
    await touchThreadDetailAccess(db, result.threadId, options?.now);
  }
  return result.data;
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
