import { and, eq, inArray, lte, not, sql } from "drizzle-orm";
import { Context, Effect, Exit, Layer, type Schema, Semaphore } from "effect";
import {
  type NewThread,
  readStateClockTable,
  threadDetailsTable,
  threadsTable,
} from "@/src/db/schema";
import { edXmlToPlaintext } from "@/src/lib/document/markdownToXml";
import { DbError } from "@/src/lib/effect/errors";
import { SessionService } from "@/src/lib/effect/session";
import {
  deleteThreadDetailById,
  MAX_CACHED_THREAD_DETAILS,
  readCachedThreadDetailFromDb,
  touchThreadDetailAccess,
  upsertThreadDetailInDb,
} from "@/src/lib/effect/threadDetailDb";
import type {
  EdComment,
  PostThreadResponseThread,
  ThreadDetailResponse,
  ThreadUser,
} from "@/src/lib/schema";
import { clearParsedXmlCache } from "@/src/lib/threadDetailStore";
import type { Db } from "@/src/providers/dbProvider";

type ApiThreadUser = Schema.Schema.Type<typeof ThreadUser>;
type ApiPostThread = Schema.Schema.Type<typeof PostThreadResponseThread>;
type ApiThreadDetailResponse = Schema.Schema.Type<typeof ThreadDetailResponse>;
type ApiEdComment = Schema.Schema.Type<typeof EdComment>;

export interface ThreadAuthorSummary {
  readonly id: number;
  readonly name: string;
  readonly avatar: string | null;
}

export interface ThreadStoreShape {
  readonly upsertThreads: (
    courseId: number,
    apiThreads: readonly ApiThreadUser[],
    options?: {
      readonly sessionEpoch?: number;
      readonly readStateVersion?: number;
    },
  ) => Effect.Effect<boolean, DbError>;

  readonly syncCourseThreadsPage: (
    courseId: number,
    apiThreads: readonly ApiThreadUser[],
    options?: {
      readonly category?: string;
      readonly sort?: string;
      readonly sessionEpoch?: number;
      readonly readStateVersion?: number;
    },
  ) => Effect.Effect<boolean, DbError>;

  readonly upsertCreatedThread: (
    courseId: number,
    thread: ApiPostThread,
    currentUser?: ThreadAuthorSummary | null,
  ) => Effect.Effect<void, DbError>;

  readonly updateEditedThread: (
    thread: ApiPostThread,
  ) => Effect.Effect<void, DbError>;

  readonly incrementReplyCount: (
    threadId: number,
    isAnswer: boolean,
  ) => Effect.Effect<void, DbError>;

  readonly updateThreadStar: (
    threadId: number,
    isStarred: boolean,
    starCount: number,
    options?: { readonly sessionEpoch?: number },
  ) => Effect.Effect<boolean, DbError>;

  readonly updateThreadVote: (
    threadId: number,
    isVoted: boolean,
    voteCount: number,
    options?: { readonly sessionEpoch?: number },
  ) => Effect.Effect<boolean, DbError>;

  readonly updateCommentVote: (
    threadId: number,
    commentId: number,
    isVoted: boolean,
    voteCount: number,
    options?: { readonly sessionEpoch?: number },
  ) => Effect.Effect<boolean, DbError>;

  readonly markThreadSeen: (
    threadId: number,
    options?: { readonly sessionEpoch?: number },
  ) => Effect.Effect<boolean, DbError>;

  /**
   * Allocates a strictly monotonic logical version backed by SQLite so
   * foreground and background runtimes share a single read-state ordering.
   * Sync callers should capture this before fetching from the server and pass
   * it back to `upsertThreads` / `syncCourseThreadsPage` so stale or
   * out-of-order snapshots cannot overwrite newer read-state observations.
   */
  readonly captureReadStateVersion: () => Effect.Effect<number, DbError>;

  /**
   * Tracks an in-flight server viewed request for a thread so concurrent sync
   * snapshots that started before the server confirmed the view cannot revert
   * `isSeen` back to `false`.
   */
  readonly trackThreadView: <E>(
    threadId: number,
    effect: Effect.Effect<boolean, E>,
    options?: { readonly sessionEpoch?: number },
  ) => Effect.Effect<boolean, E>;

  readonly getCachedThreadDetail: (
    courseId: number,
    threadNumber: number,
    options?: { readonly now?: number; readonly touch?: boolean },
  ) => Effect.Effect<ApiThreadDetailResponse | null, DbError>;

  readonly upsertThreadDetail: (
    courseId: number,
    threadNumber: number,
    data: ApiThreadDetailResponse,
    options?: {
      readonly now?: number;
      readonly maxEntries?: number;
      readonly sessionEpoch?: number;
    },
  ) => Effect.Effect<boolean, DbError>;

  readonly getExistingThreadIds: (
    ids: readonly number[],
  ) => Effect.Effect<Set<number>, DbError>;

  readonly clearThreadDetails: () => Effect.Effect<void, DbError>;

  /**
   * Invalidates the current session epoch, waits for any active write permit,
   * and wipes `threads`, `thread_details`, and the in-memory XML cache.
   */
  readonly clearAll: () => Effect.Effect<void, DbError>;

  /**
   * Waits for any in-flight write permit to drain (used after session epoch
   * invalidation so sign-out cannot race with an in-progress batch).
   */
  readonly drainWrites: () => Effect.Effect<void>;
}

export class ThreadStore extends Context.Service<
  ThreadStore,
  ThreadStoreShape
>()("EdGo/ThreadStore") {}

// ---------------------------------------------------------------------------
// Internal helpers

const BATCH_SIZE = 39;

function toDbThread(
  courseId: number,
  t: ApiThreadUser,
  readStateVersion: number,
): NewThread & { id: number } {
  return {
    id: t.id,
    courseId,
    title: t.title,
    number: t.number,
    userId: t.user_id,
    type: t.type,
    content: t.content,
    document: t.document,
    category: t.category,
    subcategory: t.subcategory,
    subsubcategory: t.subsubcategory,
    starCount: t.star_count,
    viewCount: t.view_count,
    voteCount: t.vote_count,
    replyCount: t.reply_count,
    isPinned: t.is_pinned,
    isAnswered: t.is_answered,
    isStudentAnswered: t.is_student_answered,
    isStaffAnswered: t.is_staff_answered,
    isAnonymous: t.is_anonymous,
    user: t.user,
    createdAt: t.created_at,
    updatedAt: t.updated_at ?? null,
    isStarred: t.is_starred,
    isVoted: (t.vote ?? 0) === 1,
    isSeen: t.is_seen,
    readStateVersion,
    isHidden: false,
  };
}

const upsertConflict = {
  target: threadsTable.id,
  set: {
    title: sql`excluded.title`,
    number: sql`excluded.number`,
    type: sql`excluded.type`,
    content: sql`excluded.content`,
    document: sql`excluded.document`,
    category: sql`excluded.category`,
    subcategory: sql`excluded.subcategory`,
    subsubcategory: sql`excluded.subsubcategory`,
    starCount: sql`excluded.star_count`,
    viewCount: sql`excluded.view_count`,
    voteCount: sql`excluded.vote_count`,
    replyCount: sql`excluded.reply_count`,
    isPinned: sql`excluded.is_pinned`,
    isAnswered: sql`excluded.is_answered`,
    isStudentAnswered: sql`excluded.is_student_answered`,
    isStaffAnswered: sql`excluded.is_staff_answered`,
    isAnonymous: sql`excluded.is_anonymous`,
    user: sql`excluded.user`,
    createdAt: sql`excluded.created_at`,
    updatedAt: sql`excluded.updated_at`,
    isStarred: sql`excluded.is_starred`,
    isVoted: sql`excluded.is_voted`,
    isSeen: sql`CASE WHEN excluded.read_state_version >= ${threadsTable.readStateVersion} THEN excluded.is_seen ELSE ${threadsTable.isSeen} END`,
    readStateVersion: sql`CASE WHEN excluded.read_state_version >= ${threadsTable.readStateVersion} THEN excluded.read_state_version ELSE ${threadsTable.readStateVersion} END`,
    isHidden: sql`excluded.is_hidden`,
  },
} as const;

function updateCommentVoteInTree(
  comments: readonly ApiEdComment[],
  commentId: number,
  isVoted: boolean,
  voteCount: number,
): { list: ApiEdComment[]; found: boolean } {
  let found = false;
  const list = comments.map((c) => {
    if (c.id === commentId) {
      found = true;
      return {
        ...c,
        vote: isVoted ? 1 : 0,
        vote_count: voteCount,
      };
    }
    if (c.comments.length > 0) {
      const sub = updateCommentVoteInTree(
        c.comments,
        commentId,
        isVoted,
        voteCount,
      );
      if (sub.found) {
        found = true;
        return { ...c, comments: sub.list };
      }
    }
    return c;
  });
  return { list, found };
}

async function patchCachedThreadDetailJson(
  db: Db,
  threadId: number,
  patcher: (detail: Record<string, unknown>) => Record<string, unknown> | null,
): Promise<void> {
  const rows = await db
    .select({
      threadId: threadDetailsTable.threadId,
      detailJson: threadDetailsTable.detailJson,
    })
    .from(threadDetailsTable)
    .where(eq(threadDetailsTable.threadId, threadId))
    .limit(1);

  const row = rows[0];
  if (!row) return;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(row.detailJson) as Record<string, unknown>;
  } catch {
    return;
  }

  const next = patcher(parsed);
  if (!next) return;

  await db
    .update(threadDetailsTable)
    .set({ detailJson: JSON.stringify(next) })
    .where(eq(threadDetailsTable.threadId, threadId));
}

async function markHiddenThreadsInDb(
  db: Db,
  courseId: number,
  apiThreads: readonly ApiThreadUser[],
  options: { category?: string; sort?: string },
): Promise<void> {
  if (options.category) return;
  if ((options.sort ?? "new") !== "new") return;
  if (apiThreads.length === 0) return;

  const nonPinned = apiThreads.filter((t) => !t.is_pinned);
  if (nonPinned.length === 0) return;

  let min = Infinity;
  let max = -Infinity;
  for (const t of nonPinned) {
    if (t.number < min) min = t.number;
    if (t.number > max) max = t.number;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return;

  const returnedIds = apiThreads.map((t) => t.id);

  await db
    .update(threadsTable)
    .set({ isHidden: true })
    .where(
      and(
        eq(threadsTable.courseId, courseId),
        eq(threadsTable.isHidden, false),
        eq(threadsTable.isPinned, false),
        sql`${threadsTable.number} BETWEEN ${min} AND ${max}`,
        not(inArray(threadsTable.id, returnedIds)),
      ),
    );
}

// ---------------------------------------------------------------------------
// Layer Constructor

export function makeThreadStoreLayer(db: Db) {
  return Layer.effect(
    ThreadStore,
    Effect.gen(function* () {
      const session = yield* SessionService;
      const writeSemaphore = yield* Semaphore.make(1);
      const supportsClockTable =
        typeof (db as { select?: unknown }).select === "function";
      let fallbackReadStateVersion = 0;
      const locallySeenVersion = new Map<number, number>();
      const pendingViews = new Map<number, Set<symbol>>();

      const allocateReadStateVersionInDb = async (): Promise<number> => {
        if (!supportsClockTable) {
          fallbackReadStateVersion += 1;
          return fallbackReadStateVersion;
        }
        const rows = await db
          .insert(readStateClockTable)
          .values({ id: 1, version: 1 })
          .onConflictDoUpdate({
            target: readStateClockTable.id,
            set: { version: sql`${readStateClockTable.version} + 1` },
          })
          .returning({ version: readStateClockTable.version });
        const allocated = rows[0]?.version;
        if (typeof allocated === "number") {
          fallbackReadStateVersion = Math.max(
            fallbackReadStateVersion,
            allocated,
          );
          return allocated;
        }
        fallbackReadStateVersion += 1;
        return fallbackReadStateVersion;
      };

      const dbTry = <A>(
        label: string,
        fn: () => Promise<A>,
      ): Effect.Effect<A, DbError> =>
        Effect.tryPromise({
          try: fn,
          catch: (cause) =>
            new DbError({
              message: `${label}: ${String(cause)}`,
              cause,
            }),
        });

      const isEpochCurrent = (expectedEpoch?: number): boolean =>
        expectedEpoch === undefined ||
        expectedEpoch === session.getSessionEpochSync();

      const upsertThreadsBatched = (
        courseId: number,
        apiThreads: readonly ApiThreadUser[],
        expectedEpoch: number,
        observedVersion?: number,
      ): Effect.Effect<boolean, DbError> =>
        Effect.gen(function* () {
          if (!isEpochCurrent(expectedEpoch)) return false;
          if (apiThreads.length === 0) return isEpochCurrent(expectedEpoch);

          const syncVersion =
            observedVersion !== undefined
              ? observedVersion
              : yield* writeSemaphore.withPermit(
                  Effect.gen(function* () {
                    if (!isEpochCurrent(expectedEpoch)) return -1;
                    return yield* dbTry(
                      "Failed to allocate read-state version",
                      () => allocateReadStateVersionInDb(),
                    );
                  }),
                );
          if (syncVersion < 0 || !isEpochCurrent(expectedEpoch)) return false;

          const rows = apiThreads.map((t) =>
            toDbThread(courseId, t, syncVersion),
          );

          for (let i = 0; i < rows.length; i += BATCH_SIZE) {
            if (!isEpochCurrent(expectedEpoch)) return false;
            const batch = rows.slice(i, i + BATCH_SIZE);
            // Execute each batch under a single permit so clearAll() can cleanly
            // interleave between batches once sessionEpoch is bumped, and execute
            // each Drizzle query strictly once.
            const wroteBatch = yield* writeSemaphore.withPermit(
              Effect.gen(function* () {
                if (!isEpochCurrent(expectedEpoch)) return false;
                const effectiveBatch: NewThread[] = batch.map((row) => {
                  if (!row.isSeen) {
                    const hasPendingView =
                      (pendingViews.get(row.id)?.size ?? 0) > 0;
                    const localSeenVersion = locallySeenVersion.get(row.id);
                    if (
                      hasPendingView ||
                      (localSeenVersion !== undefined &&
                        syncVersion < localSeenVersion)
                    ) {
                      return {
                        ...row,
                        isSeen: true,
                        readStateVersion: localSeenVersion ?? 0,
                      };
                    }
                  }
                  return row;
                });
                yield* dbTry("Failed to upsert threads batch", () =>
                  Promise.resolve(
                    db
                      .insert(threadsTable)
                      .values(effectiveBatch)
                      .onConflictDoUpdate(upsertConflict),
                  ),
                );
                return true;
              }),
            );
            if (!wroteBatch) return false;
          }

          return isEpochCurrent(expectedEpoch);
        });

      const upsertThreads: ThreadStoreShape["upsertThreads"] = (
        courseId,
        apiThreads,
        options,
      ) =>
        upsertThreadsBatched(
          courseId,
          apiThreads,
          options?.sessionEpoch ?? session.getSessionEpochSync(),
          options?.readStateVersion,
        );

      const syncCourseThreadsPage: ThreadStoreShape["syncCourseThreadsPage"] = (
        courseId,
        apiThreads,
        options,
      ) => {
        const expectedEpoch =
          options?.sessionEpoch ?? session.getSessionEpochSync();
        return Effect.gen(function* () {
          const wrote = yield* upsertThreadsBatched(
            courseId,
            apiThreads,
            expectedEpoch,
            options?.readStateVersion,
          );
          if (!wrote || !isEpochCurrent(expectedEpoch)) return false;

          return yield* writeSemaphore.withPermit(
            Effect.gen(function* () {
              if (!isEpochCurrent(expectedEpoch)) return false;
              yield* dbTry("Failed to mark hidden threads", () =>
                markHiddenThreadsInDb(db, courseId, apiThreads, {
                  category: options?.category,
                  sort: options?.sort,
                }),
              );
              return isEpochCurrent(expectedEpoch);
            }),
          );
        });
      };

      const upsertCreatedThread: ThreadStoreShape["upsertCreatedThread"] = (
        courseId,
        thread,
        currentUser,
      ) =>
        writeSemaphore.withPermit(
          dbTry("Failed to sync created thread to DB", async () => {
            const row: NewThread = {
              id: thread.id,
              courseId,
              title: thread.title,
              number: thread.number,
              userId: thread.user_id,
              type: thread.type,
              content: thread.content,
              document: thread.document ?? edXmlToPlaintext(thread.content),
              category: thread.category,
              subcategory: thread.subcategory ?? "",
              subsubcategory: thread.subsubcategory ?? "",
              starCount: thread.star_count ?? 0,
              viewCount: thread.view_count ?? 0,
              voteCount: thread.vote_count ?? 0,
              replyCount: thread.reply_count ?? 0,
              isPinned: thread.is_pinned,
              isAnswered: thread.is_answered ?? false,
              isStudentAnswered: thread.is_student_answered ?? false,
              isStaffAnswered: thread.is_staff_answered ?? false,
              isAnonymous: thread.is_anonymous,
              isStarred: thread.is_starred ?? false,
              isVoted: (thread.vote ?? 0) === 1,
              isSeen: true,
              isHidden: false,
              user:
                thread.user ??
                (thread.is_anonymous ? null : (currentUser ?? null)),
              createdAt: thread.created_at,
              updatedAt: thread.updated_at ?? null,
            };

            await db
              .insert(threadsTable)
              .values(row)
              .onConflictDoUpdate({
                target: threadsTable.id,
                set: {
                  title: sql`excluded.title`,
                  type: sql`excluded.type`,
                  content: sql`excluded.content`,
                  document: sql`excluded.document`,
                  category: sql`excluded.category`,
                  subcategory: sql`excluded.subcategory`,
                  subsubcategory: sql`excluded.subsubcategory`,
                  isPinned: sql`excluded.is_pinned`,
                  isAnonymous: sql`excluded.is_anonymous`,
                  updatedAt: sql`excluded.updated_at`,
                  isHidden: sql`excluded.is_hidden`,
                },
              });
          }),
        );

      const updateEditedThread: ThreadStoreShape["updateEditedThread"] = (
        thread,
      ) =>
        writeSemaphore.withPermit(
          dbTry("Failed to update edited thread in DB", async () => {
            await db
              .update(threadsTable)
              .set({
                title: thread.title,
                type: thread.type,
                content: thread.content,
                document: thread.document ?? edXmlToPlaintext(thread.content),
                category: thread.category,
                subcategory: thread.subcategory ?? "",
                subsubcategory: thread.subsubcategory ?? "",
                isPinned: thread.is_pinned,
                isAnonymous: thread.is_anonymous,
                updatedAt: thread.updated_at ?? new Date().toISOString(),
              })
              .where(eq(threadsTable.id, thread.id));
          }),
        );

      const incrementReplyCount: ThreadStoreShape["incrementReplyCount"] = (
        threadId,
        isAnswer,
      ) =>
        writeSemaphore.withPermit(
          dbTry("Failed to increment reply count in DB", async () => {
            await db
              .update(threadsTable)
              .set({
                replyCount: sql`${threadsTable.replyCount} + 1`,
                ...(isAnswer ? { isAnswered: true } : {}),
              })
              .where(eq(threadsTable.id, threadId));
          }),
        );

      const updateThreadStar: ThreadStoreShape["updateThreadStar"] = (
        threadId,
        isStarred,
        starCount,
        options,
      ) => {
        const expectedEpoch =
          options?.sessionEpoch ?? session.getSessionEpochSync();
        return writeSemaphore.withPermit(
          Effect.gen(function* () {
            if (!isEpochCurrent(expectedEpoch)) return false;
            yield* dbTry("Failed to update thread star in DB", async () => {
              await db
                .update(threadsTable)
                .set({ isStarred, starCount })
                .where(eq(threadsTable.id, threadId));
              await patchCachedThreadDetailJson(db, threadId, (detail) => ({
                ...detail,
                is_starred: isStarred,
                star_count: starCount,
              }));
            });
            return true;
          }),
        );
      };

      const updateThreadVote: ThreadStoreShape["updateThreadVote"] = (
        threadId,
        isVoted,
        voteCount,
        options,
      ) => {
        const expectedEpoch =
          options?.sessionEpoch ?? session.getSessionEpochSync();
        return writeSemaphore.withPermit(
          Effect.gen(function* () {
            if (!isEpochCurrent(expectedEpoch)) return false;
            yield* dbTry("Failed to update thread vote in DB", async () => {
              await db
                .update(threadsTable)
                .set({ isVoted, voteCount })
                .where(eq(threadsTable.id, threadId));
              await patchCachedThreadDetailJson(db, threadId, (detail) => ({
                ...detail,
                vote: isVoted ? 1 : 0,
                vote_count: voteCount,
              }));
            });
            return true;
          }),
        );
      };

      const updateCommentVote: ThreadStoreShape["updateCommentVote"] = (
        threadId,
        commentId,
        isVoted,
        voteCount,
        options,
      ) => {
        const expectedEpoch =
          options?.sessionEpoch ?? session.getSessionEpochSync();
        return writeSemaphore.withPermit(
          Effect.gen(function* () {
            if (!isEpochCurrent(expectedEpoch)) return false;
            yield* dbTry("Failed to update comment vote in DB", async () => {
              await patchCachedThreadDetailJson(db, threadId, (detail) => {
                const comments = Array.isArray(detail.comments)
                  ? (detail.comments as ApiEdComment[])
                  : [];
                const answers = Array.isArray(detail.answers)
                  ? (detail.answers as ApiEdComment[])
                  : [];
                const inComments = updateCommentVoteInTree(
                  comments,
                  commentId,
                  isVoted,
                  voteCount,
                );
                if (inComments.found) {
                  return { ...detail, comments: inComments.list };
                }
                const inAnswers = updateCommentVoteInTree(
                  answers,
                  commentId,
                  isVoted,
                  voteCount,
                );
                if (inAnswers.found) {
                  return { ...detail, answers: inAnswers.list };
                }
                return null;
              });
            });
            return true;
          }),
        );
      };

      const markThreadSeen: ThreadStoreShape["markThreadSeen"] = (
        threadId,
        options,
      ) => {
        const expectedEpoch =
          options?.sessionEpoch ?? session.getSessionEpochSync();
        return writeSemaphore.withPermit(
          Effect.gen(function* () {
            if (!isEpochCurrent(expectedEpoch)) return false;
            const version = yield* dbTry(
              "Failed to mark thread seen in DB",
              async () => {
                const nextVersion = await allocateReadStateVersionInDb();
                await db
                  .update(threadsTable)
                  .set({ isSeen: true, readStateVersion: nextVersion })
                  .where(
                    and(
                      eq(threadsTable.id, threadId),
                      lte(threadsTable.readStateVersion, nextVersion),
                    ),
                  );
                await patchCachedThreadDetailJson(db, threadId, (detail) => ({
                  ...detail,
                  is_seen: true,
                }));
                return nextVersion;
              },
            );
            if (!isEpochCurrent(expectedEpoch)) return false;
            locallySeenVersion.set(threadId, version);
            return true;
          }),
        );
      };

      const captureReadStateVersion: ThreadStoreShape["captureReadStateVersion"] =
        () =>
          writeSemaphore.withPermit(
            dbTry("Failed to allocate read-state version", () =>
              allocateReadStateVersionInDb(),
            ),
          );

      const trackThreadView: ThreadStoreShape["trackThreadView"] = (
        threadId,
        effect,
        options,
      ) =>
        Effect.acquireUseRelease(
          Effect.sync(() => {
            const expectedEpoch =
              options?.sessionEpoch ?? session.getSessionEpochSync();
            if (!isEpochCurrent(expectedEpoch)) {
              return { token: null as symbol | null, expectedEpoch };
            }
            const token = Symbol();
            let set = pendingViews.get(threadId);
            if (!set) {
              set = new Set();
              pendingViews.set(threadId, set);
            }
            set.add(token);
            return { token, expectedEpoch };
          }),
          ({ token }) => (token === null ? Effect.succeed(false) : effect),
          ({ token, expectedEpoch }, exit) => {
            if (token === null) return Effect.void;
            const releasePending = Effect.sync(() => {
              const set = pendingViews.get(threadId);
              if (set) {
                set.delete(token);
                if (set.size === 0) {
                  pendingViews.delete(threadId);
                }
              }
            });
            const recordLocalSeen = (version: number) => {
              if (!isEpochCurrent(expectedEpoch)) return;
              const prev = locallySeenVersion.get(threadId) ?? 0;
              if (version > prev) {
                locallySeenVersion.set(threadId, version);
              }
            };

            if (
              !Exit.isSuccess(exit) ||
              exit.value !== true ||
              !isEpochCurrent(expectedEpoch)
            ) {
              return releasePending;
            }

            return writeSemaphore
              .withPermit(
                Effect.gen(function* () {
                  if (!isEpochCurrent(expectedEpoch)) return;
                  let allocatedVersion: number | null = null;
                  yield* dbTry(
                    "Failed to confirm thread view in DB",
                    async () => {
                      const nextVersion = await allocateReadStateVersionInDb();
                      allocatedVersion = nextVersion;
                      recordLocalSeen(nextVersion);
                      await db
                        .update(threadsTable)
                        .set({
                          isSeen: true,
                          readStateVersion: nextVersion,
                        })
                        .where(
                          and(
                            eq(threadsTable.id, threadId),
                            lte(threadsTable.readStateVersion, nextVersion),
                          ),
                        );
                    },
                  ).pipe(
                    Effect.catch(() =>
                      Effect.sync(() => {
                        if (
                          allocatedVersion === null &&
                          isEpochCurrent(expectedEpoch)
                        ) {
                          fallbackReadStateVersion += 1;
                          recordLocalSeen(fallbackReadStateVersion);
                        }
                      }),
                    ),
                  );
                }),
              )
              .pipe(Effect.ensuring(releasePending));
          },
        );

      const getCachedThreadDetail: ThreadStoreShape["getCachedThreadDetail"] = (
        courseId,
        threadNumber,
        options,
      ) =>
        Effect.gen(function* () {
          // Run the read-only SELECT outside `writeSemaphore` (WAL mode) so
          // cache misses never stall behind active course-sync SQLite writes.
          const read = yield* dbTry("Failed to read cached thread detail", () =>
            readCachedThreadDetailFromDb(db, courseId, threadNumber),
          );
          if (read.status === "miss") {
            return null;
          }
          if (read.status === "corrupt") {
            yield* writeSemaphore.withPermit(
              dbTry("Failed to remove corrupt cached thread detail", () =>
                deleteThreadDetailById(db, read.threadId),
              ),
            );
            return null;
          }
          if (options?.touch !== false) {
            yield* writeSemaphore.withPermit(
              dbTry("Failed to update cached thread detail access time", () =>
                touchThreadDetailAccess(db, read.threadId, options?.now),
              ),
            );
          }
          return read.data;
        });

      const upsertThreadDetail: ThreadStoreShape["upsertThreadDetail"] = (
        courseId,
        threadNumber,
        data,
        options,
      ) => {
        const expectedEpoch =
          options?.sessionEpoch ?? session.getSessionEpochSync();
        return writeSemaphore.withPermit(
          Effect.gen(function* () {
            if (!isEpochCurrent(expectedEpoch)) return false;
            yield* dbTry("Failed to upsert thread detail", () =>
              upsertThreadDetailInDb(db, courseId, threadNumber, data, {
                now: options?.now,
                maxEntries: options?.maxEntries ?? MAX_CACHED_THREAD_DETAILS,
              }),
            );
            return isEpochCurrent(expectedEpoch);
          }),
        );
      };

      const getExistingThreadIds: ThreadStoreShape["getExistingThreadIds"] = (
        ids,
      ) =>
        ids.length === 0
          ? Effect.succeed(new Set<number>())
          : dbTry("Failed to query existing thread IDs", async () => {
              const existing = await db
                .select({ id: threadsTable.id })
                .from(threadsTable)
                .where(inArray(threadsTable.id, [...ids]))
                .execute();
              return new Set(existing.map((row) => row.id));
            });

      const clearThreadDetails: ThreadStoreShape["clearThreadDetails"] = () =>
        writeSemaphore.withPermit(
          dbTry("Failed to clear thread_details cache", async () => {
            clearParsedXmlCache();
            await db.delete(threadDetailsTable);
          }),
        );

      const clearAll: ThreadStoreShape["clearAll"] = () =>
        Effect.gen(function* () {
          yield* session.invalidateSession();
          yield* writeSemaphore.withPermit(
            dbTry(
              "Failed to clear threads and thread_details tables",
              async () => {
                locallySeenVersion.clear();
                pendingViews.clear();
                clearParsedXmlCache();
                await db.delete(threadsTable);
                await db.delete(threadDetailsTable);
              },
            ),
          );
        });

      const drainWrites: ThreadStoreShape["drainWrites"] = () =>
        writeSemaphore.withPermit(Effect.void);

      return {
        upsertThreads,
        syncCourseThreadsPage,
        upsertCreatedThread,
        updateEditedThread,
        incrementReplyCount,
        updateThreadStar,
        updateThreadVote,
        updateCommentVote,
        markThreadSeen,
        captureReadStateVersion,
        trackThreadView,
        getCachedThreadDetail,
        upsertThreadDetail,
        getExistingThreadIds,
        clearThreadDetails,
        clearAll,
        drainWrites,
      };
    }),
  );
}
