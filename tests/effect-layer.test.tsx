import { renderHook, waitFor } from "@testing-library/react-native";
import { Effect, Layer, type Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type React from "react";
import {
  syncRecentThreadsProgram,
  useRecentThreads,
} from "@/src/hooks/useRecentThreads";
import type { Draft } from "@/src/lib/drafts";
import {
  EdApiClient,
  EdApiClientLayer,
  type EdApiClientShape,
} from "@/src/lib/effect/edApiClient";
import {
  AccessError,
  ApiHttpError,
  AuthError,
  isAccessError,
  isNetworkError,
  NetworkError,
} from "@/src/lib/effect/errors";
import {
  AppRuntimeProvider,
  makeAppLayer,
  makeAppRuntime,
} from "@/src/lib/effect/runtime";
import { makeTestSessionLayer } from "@/src/lib/effect/session";
import { ThreadStore } from "@/src/lib/effect/threadStore";
import { postThread, submitWithDraftFallbackEffect } from "@/src/lib/mutations";
import type { ThreadDetailResponse, ThreadUser } from "@/src/lib/schema";
import { sendThreadViewed, syncCoursePage } from "@/src/lib/threads";
import { DbContext } from "@/src/providers/dbProvider";
import { createNodeDrizzleDb } from "@/tests/helpers/sqliteTestDb";

jest.mock("drizzle-orm/expo-sqlite/async", () => {
  const actual = jest.requireActual("drizzle-orm/expo-sqlite/async");
  return {
    ...actual,
    useLiveQuery: jest.fn(() => ({
      data: [],
      error: undefined,
      updatedAt: undefined,
    })),
  };
});

jest.mock("@/src/lib/widgets", () => ({
  refreshAndroidWidgets: jest.fn(),
}));

type ApiThreadUser = Schema.Schema.Type<typeof ThreadUser>;
type ThreadDetailResponseT = Schema.Schema.Type<typeof ThreadDetailResponse>;

function makeApiThread(
  _courseId: number,
  id: number,
  number: number,
  overrides: Partial<ApiThreadUser> = {},
): ApiThreadUser {
  return {
    id,
    user_id: 10,
    number,
    type: "question",
    title: `Thread #${number}`,
    content: `<document version="2.0"><paragraph>Body ${number}</paragraph></document>`,
    document: `Body ${number}`,
    category: "General",
    subcategory: "",
    subsubcategory: "",
    star_count: 1,
    view_count: 5,
    unique_view_count: 4,
    vote_count: 2,
    reply_count: 0,
    is_pinned: false,
    is_answered: false,
    is_student_answered: false,
    is_staff_answered: false,
    is_anonymous: false,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T01:00:00Z",
    is_starred: false,
    vote: 0,
    is_seen: false,
    user: { id: 10, name: "Alice", avatar: null },
    ...overrides,
  };
}

function makeThreadDetailResponse(
  courseId: number,
  id: number,
  number: number,
): ThreadDetailResponseT {
  return {
    thread: {
      ...makeApiThread(courseId, id, number),
      comments: [
        {
          id: 501,
          user_id: 11,
          course_id: courseId,
          thread_id: id,
          original_id: null,
          parent_id: null,
          editor_id: null,
          number: 1,
          type: "comment",
          kind: "normal",
          content:
            '<document version="2.0"><paragraph>Hi</paragraph></document>',
          document: "Hi",
          flag_count: 0,
          vote_count: 3,
          is_endorsed: false,
          is_anonymous: false,
          is_private: false,
          is_resolved: false,
          created_by_bot_id: null,
          created_at: "2026-12-01T01:00:00Z",
          updated_at: null,
          deleted_at: null,
          anonymous_id: null,
          vote: 0,
          comments: [],
        },
      ],
      answers: [],
    },
    users: [
      { id: 10, name: "Alice", avatar: null },
      { id: 11, name: "Bob", avatar: null },
    ],
  };
}

function makeMockEdApiClientLayer(overrides: Partial<EdApiClientShape> = {}) {
  const unimplemented = (name: string) => () =>
    Effect.die(new Error(`Unimplemented mock EdApiClient.${name}`));

  const mock = {
    requestJson: unimplemented("requestJson"),
    requestNoContent: unimplemented("requestNoContent"),
    getUserAndCourses: unimplemented("getUserAndCourses"),
    getRegion: unimplemented("getRegion"),
    getThreads: unimplemented("getThreads"),
    searchThreads: unimplemented("searchThreads"),
    getThreadDetail: unimplemented("getThreadDetail"),
    markThreadViewed: unimplemented("markThreadViewed"),
    starThread: unimplemented("starThread"),
    unstarThread: unimplemented("unstarThread"),
    upvoteThread: unimplemented("upvoteThread"),
    unvoteThread: unimplemented("unvoteThread"),
    upvoteComment: unimplemented("upvoteComment"),
    unvoteComment: unimplemented("unvoteComment"),
    postThread: unimplemented("postThread"),
    editThread: unimplemented("editThread"),
    postComment: unimplemented("postComment"),
    editComment: unimplemented("editComment"),
    submitCodeRun: unimplemented("submitCodeRun"),
    ...overrides,
  } as EdApiClientShape;
  return Layer.succeed(EdApiClient, mock);
}

describe("Effect command layer & ThreadStore", () => {
  test("syncCoursePage persists threads into real node:sqlite ThreadStore and marks omitted range threads hidden", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });

    let pageCall = 0;
    const edApiClientLayer = makeMockEdApiClientLayer({
      getThreads: (courseId) => {
        pageCall += 1;
        if (pageCall === 1) {
          return Effect.succeed({
            threads: [
              makeApiThread(courseId, 1003, 3),
              makeApiThread(courseId, 1002, 2),
              makeApiThread(courseId, 1001, 1),
            ],
            users: [],
          });
        }
        return Effect.succeed({
          threads: [
            makeApiThread(courseId, 1003, 3),
            makeApiThread(courseId, 1001, 1),
          ],
          users: [],
        });
      },
    });

    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );
    try {
      const first = await runtime.runPromise(syncCoursePage(42, { offset: 0 }));
      expect(first.threadCount).toBe(3);
      expect(first.nextOffset).toBe(100);
      expect(first.endOfPages).toBe(false);

      const second = await runtime.runPromise(
        syncCoursePage(42, { offset: 0 }),
      );
      expect(second.threadCount).toBe(2);

      const rows = sqliteDb
        .prepare(
          "SELECT id, number, is_hidden FROM threads ORDER BY number ASC",
        )
        .all() as Array<{ id: number; number: number; is_hidden: number }>;
      expect(
        rows.map((r) => ({
          id: r.id,
          number: r.number,
          is_hidden: r.is_hidden,
        })),
      ).toEqual([
        { id: 1001, number: 1, is_hidden: 0 },
        { id: 1002, number: 2, is_hidden: 1 },
        { id: 1003, number: 3, is_hidden: 0 },
      ]);
    } finally {
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("syncCoursePage treats AccessError as endOfPages without throwing", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });
    const edApiClientLayer = makeMockEdApiClientLayer({
      getThreads: () =>
        Effect.fail(new AccessError({ message: "Forbidden", status: 403 })),
    });

    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );
    try {
      const result = await runtime.runPromise(
        syncCoursePage(99, { offset: 0 }),
      );
      expect(result).toEqual({
        threadCount: 0,
        nextOffset: 0,
        endOfPages: true,
      });
    } finally {
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("submitWithDraftFallbackEffect retries NetworkError via Effect Schedule and does not retry ApiHttpError", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });

    let attempts = 0;
    const edApiClientLayer = makeMockEdApiClientLayer({
      postThread: () =>
        Effect.suspend(() => {
          attempts += 1;
          if (attempts <= 2) {
            return Effect.fail(new NetworkError({ message: "Socket timeout" }));
          }
          return Effect.succeed({
            status: "ok",
            thread: {
              id: 777,
              user_id: 1,
              course_id: 42,
              number: 12,
              type: "question",
              title: "Recovered",
              content:
                '<document version="2.0"><paragraph>Hi</paragraph></document>',
              category: "General",
              is_pinned: false,
              is_anonymous: false,
              created_at: "2026-12-01T00:00:00Z",
            },
          });
        }),
    });

    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );

    const sampleDraft: Draft = {
      key: "draft:new-thread:42:test",
      kind: "new-thread",
      draftId: "test",
      courseId: 42,
      threadType: "question",
      title: "Recovered",
      category: "General",
      subcategory: "",
      subsubcategory: "",
      body: "Hi",
      editorMode: "markdown",
      isPrivate: false,
      isAnonymous: false,
      isPinned: false,
      isMegathread: false,
      anonymousComments: false,
      updatedAt: 1,
    };

    try {
      const retries: number[] = [];
      const deleted: string[] = [];
      const saved: Draft[] = [];
      const outcome = await runtime.runPromise(
        submitWithDraftFallbackEffect(
          postThread(42, {
            type: "question",
            title: "Recovered",
            category: "General",
            subcategory: "",
            subsubcategory: "",
            content:
              '<document version="2.0"><paragraph>Hi</paragraph></document>',
            is_pinned: false,
            is_private: false,
            is_anonymous: false,
            is_megathread: false,
            anonymous_comments: false,
          }),
          {
            draft: sampleDraft,
            maxRetries: 3,
            baseDelayMs: 1,
            onRetry: (attempt) => retries.push(attempt),
            deleteDraftFn: (k) => deleted.push(k),
            saveDraftFn: (d) => saved.push(d),
          },
        ),
      );

      expect(outcome.status).toBe("succeeded");
      if (outcome.status === "succeeded") {
        expect(outcome.result.thread.id).toBe(777);
      }
      expect(attempts).toBe(3);
      expect(retries).toEqual([1, 2]);
      expect(deleted).toEqual([sampleDraft.key]);
      expect(saved).toHaveLength(0);

      // Non-network API error fails immediately without retries or saving draft
      let apiAttempts = 0;
      const failedOutcome = await runtime.runPromise(
        submitWithDraftFallbackEffect(
          Effect.suspend(() => {
            apiAttempts += 1;
            return Effect.fail(
              new ApiHttpError({ message: "Validation failed", status: 400 }),
            );
          }),
          {
            draft: sampleDraft,
            maxRetries: 3,
            baseDelayMs: 1,
            deleteDraftFn: (k) => deleted.push(k),
            saveDraftFn: (d) => saved.push(d),
          },
        ),
      );
      expect(failedOutcome.status).toBe("failed");
      expect(apiAttempts).toBe(1);
      expect(saved).toHaveLength(0);
    } finally {
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("syncRecentThreadsProgram bounds concurrency to 4, skips inaccessible courses, and persists threads to SQLite", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });

    let inFlight = 0;
    let maxInFlight = 0;
    const fetchedCourses: number[] = [];

    const edApiClientLayer = makeMockEdApiClientLayer({
      getThreads: (courseId) =>
        Effect.tryPromise({
          try: async () => {
            inFlight += 1;
            maxInFlight = Math.max(maxInFlight, inFlight);
            fetchedCourses.push(courseId);
            await new Promise((r) => setTimeout(r, 15));
            inFlight -= 1;
            if (courseId === 3) {
              throw new AccessError({ message: "Forbidden", status: 403 });
            }
            return {
              threads: [makeApiThread(courseId, courseId * 100 + 1, 1)],
              users: [],
            };
          },
          catch: (err) => err as AccessError,
        }),
    });

    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const courseIds = [1, 2, 3, 4, 5, 6, 7, 8];
      const valid = await runtime.runPromise(
        syncRecentThreadsProgram(courseIds, 5),
      );
      expect(valid).toBe(true);
      expect(maxInFlight).toBeLessThanOrEqual(4);
      expect(fetchedCourses).toHaveLength(8);

      const rows = sqliteDb
        .prepare("SELECT course_id FROM threads ORDER BY course_id ASC")
        .all() as Array<{ course_id: number }>;
      expect(rows.map((r) => r.course_id)).toEqual([1, 2, 4, 5, 6, 7, 8]);
    } finally {
      warnSpy.mockRestore();
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("ThreadStore clearAll serializes behind Semaphore(1) and prevents sign-out DB write races", async () => {
    let batch1Started!: () => void;
    let releaseBatch1!: () => void;
    const batch1Gate = new Promise<void>((r) => {
      batch1Started = r;
    });
    const batch1Resume = new Promise<void>((r) => {
      releaseBatch1 = r;
    });

    let insertCount = 0;
    const { db, sqliteDb } = createNodeDrizzleDb({
      onExecute: async (sqlText) => {
        if (/^\s*insert into "threads"/i.test(sqlText)) {
          insertCount += 1;
          if (insertCount === 1) {
            batch1Started();
            await batch1Resume;
          }
        }
      },
    });

    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });
    const edApiClientLayer = makeMockEdApiClientLayer();
    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );

    try {
      await runtime.runPromise(
        ThreadStore.use((store) =>
          store.upsertThreadDetail(
            42,
            1,
            makeThreadDetailResponse(42, 5001, 1),
          ),
        ),
      );

      // 80 threads -> 3 batches (39 + 39 + 2)
      const manyThreads = Array.from({ length: 80 }, (_, idx) =>
        makeApiThread(42, 2000 + idx, idx + 1),
      );

      const upsertPromise = runtime.runPromise(
        ThreadStore.use((store) => store.upsertThreads(42, manyThreads)),
      );

      await batch1Gate;

      let clearFinished = false;
      const clearPromise = runtime
        .runPromise(ThreadStore.use((store) => store.clearAll()))
        .then(() => {
          clearFinished = true;
        });

      await new Promise((r) => setTimeout(r, 15));
      expect(clearFinished).toBe(false);

      releaseBatch1();

      const [wrote] = await Promise.all([upsertPromise, clearPromise]);
      expect(wrote).toBe(false);
      expect(insertCount).toBe(1);

      const threadsCount = (
        sqliteDb.prepare("SELECT COUNT(*) as c FROM threads").get() as {
          c: number;
        }
      ).c;
      const detailsCount = (
        sqliteDb.prepare("SELECT COUNT(*) as c FROM thread_details").get() as {
          c: number;
        }
      ).c;
      expect(threadsCount).toBe(0);
      expect(detailsCount).toBe(0);
    } finally {
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("ThreadStore persists star, thread vote, and comment vote to both threads and thread_details", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });
    const edApiClientLayer = makeMockEdApiClientLayer();
    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );

    try {
      await runtime.runPromise(
        ThreadStore.use((store) =>
          store.upsertThreads(42, [makeApiThread(42, 5001, 1)]),
        ),
      );
      await runtime.runPromise(
        ThreadStore.use((store) =>
          store.upsertThreadDetail(
            42,
            1,
            makeThreadDetailResponse(42, 5001, 1),
          ),
        ),
      );

      await runtime.runPromise(
        ThreadStore.use((store) => store.updateThreadStar(5001, true, 2)),
      );
      await runtime.runPromise(
        ThreadStore.use((store) => store.updateThreadVote(5001, true, 3)),
      );
      await runtime.runPromise(
        ThreadStore.use((store) => store.updateCommentVote(5001, 501, true, 4)),
      );

      const threadRow = sqliteDb
        .prepare(
          "SELECT is_starred, star_count, is_voted, vote_count FROM threads WHERE id = 5001",
        )
        .get() as {
        is_starred: number;
        star_count: number;
        is_voted: number;
        vote_count: number;
      };
      expect(threadRow).toEqual({
        is_starred: 1,
        star_count: 2,
        is_voted: 1,
        vote_count: 3,
      });

      const cached = await runtime.runPromise(
        ThreadStore.use((store) => store.getCachedThreadDetail(42, 1)),
      );
      expect(cached?.thread.is_starred).toBe(true);
      expect(cached?.thread.star_count).toBe(2);
      expect(cached?.thread.vote).toBe(1);
      expect(cached?.thread.vote_count).toBe(3);
      expect(cached?.thread.comments[0].vote).toBe(1);
      expect(cached?.thread.comments[0].vote_count).toBe(4);
    } finally {
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("ThreadStore caches server-authoritative is_seen on sync and sendThreadViewed updates local cache", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });
    const viewedIds: number[] = [];
    const edApiClientLayer = makeMockEdApiClientLayer({
      markThreadViewed: (threadId) =>
        Effect.sync(() => {
          viewedIds.push(threadId);
          return true;
        }),
    });
    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );

    try {
      // Initial sync caches server is_seen values (one unread, one read)
      await runtime.runPromise(
        ThreadStore.use((store) =>
          store.upsertThreads(42, [
            makeApiThread(42, 6001, 1, { is_seen: false }),
            makeApiThread(42, 6002, 2, { is_seen: true }),
          ]),
        ),
      );
      await runtime.runPromise(
        ThreadStore.use((store) =>
          store.upsertThreadDetail(
            42,
            1,
            makeThreadDetailResponse(42, 6001, 1),
          ),
        ),
      );

      const initialRows = sqliteDb
        .prepare("SELECT id, is_seen FROM threads ORDER BY id ASC")
        .all() as Array<{ id: number; is_seen: number }>;
      expect(initialRows).toEqual([
        { id: 6001, is_seen: 0 },
        { id: 6002, is_seen: 1 },
      ]);

      // Viewing an unread thread updates the local cache and calls the server
      const ok = await runtime.runPromise(sendThreadViewed(6001));
      expect(ok).toBe(true);
      expect(viewedIds).toEqual([6001]);

      const afterViewRow = sqliteDb
        .prepare("SELECT is_seen FROM threads WHERE id = 6001")
        .get() as { is_seen: number };
      expect(afterViewRow.is_seen).toBe(1);

      const cachedDetail = await runtime.runPromise(
        ThreadStore.use((store) => store.getCachedThreadDetail(42, 1)),
      );
      expect(cachedDetail?.thread.is_seen).toBe(true);

      // Server remains authoritative on subsequent sync (e.g. marked unread elsewhere)
      await runtime.runPromise(
        ThreadStore.use((store) =>
          store.upsertThreads(42, [
            makeApiThread(42, 6001, 1, { is_seen: false }),
            makeApiThread(42, 6002, 2, { is_seen: true }),
          ]),
        ),
      );

      const syncedRows = sqliteDb
        .prepare("SELECT id, is_seen FROM threads ORDER BY id ASC")
        .all() as Array<{ id: number; is_seen: number }>;
      expect(syncedRows).toEqual([
        { id: 6001, is_seen: 0 },
        { id: 6002, is_seen: 1 },
      ]);
    } finally {
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("stale sync snapshots predating a local view do not revert is_seen, while later syncs still apply", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });

    let staleSyncStartedResolve!: () => void;
    const staleSyncStarted = new Promise<void>((resolve) => {
      staleSyncStartedResolve = resolve;
    });
    let releaseStaleSync!: () => void;
    const staleSyncGate = new Promise<void>((resolve) => {
      releaseStaleSync = resolve;
    });
    let midViewSyncStartedResolve!: () => void;
    const midViewSyncStarted = new Promise<void>((resolve) => {
      midViewSyncStartedResolve = resolve;
    });
    let releaseMidViewSync!: () => void;
    const midViewSyncGate = new Promise<void>((resolve) => {
      releaseMidViewSync = resolve;
    });
    let markViewedStartedResolve!: () => void;
    const markViewedStarted = new Promise<void>((resolve) => {
      markViewedStartedResolve = resolve;
    });
    let releaseMarkViewed!: () => void;
    const markViewedGate = new Promise<void>((resolve) => {
      releaseMarkViewed = resolve;
    });

    let getThreadsCall = 0;
    const edApiClientLayer = makeMockEdApiClientLayer({
      getThreads: () => {
        getThreadsCall += 1;
        const call = getThreadsCall;
        if (call === 1) {
          // Started before local view; commits after markThreadViewed succeeds
          return Effect.promise(async () => {
            staleSyncStartedResolve();
            await staleSyncGate;
            return {
              threads: [
                makeApiThread(42, 7001, 1, { is_seen: false }),
                makeApiThread(42, 7002, 2, { is_seen: false }),
              ],
              users: [],
            };
          });
        }
        if (call === 2) {
          // Started while markThreadViewed is still in flight
          return Effect.promise(async () => {
            midViewSyncStartedResolve();
            await midViewSyncGate;
            return {
              threads: [makeApiThread(42, 7001, 1, { is_seen: false })],
              users: [],
            };
          });
        }
        // Started after sendThreadViewed completed (e.g. marked unread elsewhere)
        return Effect.succeed({
          threads: [makeApiThread(42, 7001, 1, { is_seen: false })],
          users: [],
        });
      },
      markThreadViewed: () =>
        Effect.promise(async () => {
          markViewedStartedResolve();
          await markViewedGate;
          return true;
        }),
    });

    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );

    try {
      // Seed 7001 unread, 7002 read
      await runtime.runPromise(
        ThreadStore.use((store) =>
          store.upsertThreads(42, [
            makeApiThread(42, 7001, 1, { is_seen: false }),
            makeApiThread(42, 7002, 2, { is_seen: true }),
          ]),
        ),
      );

      // 1. Start stale sync before the user views thread 7001
      const staleSyncPromise = runtime.runPromise(syncCoursePage(42));
      await staleSyncStarted;

      // 2. User views thread 7001; local markThreadSeen completes while server call is in flight
      const viewPromise = runtime.runPromise(sendThreadViewed(7001));
      await markViewedStarted;

      const afterLocalMark = sqliteDb
        .prepare("SELECT is_seen FROM threads WHERE id = 7001")
        .get() as { is_seen: number };
      expect(afterLocalMark.is_seen).toBe(1);

      // 3. A second sync starts while api.markThreadViewed is still in flight
      const midViewSyncPromise = runtime.runPromise(syncCoursePage(42));
      await midViewSyncStarted;

      // 4. Server confirms markThreadViewed
      releaseMarkViewed();
      expect(await viewPromise).toBe(true);

      // 5. Both earlier syncs now commit their stale is_seen=false snapshots
      releaseStaleSync();
      releaseMidViewSync();
      await Promise.all([staleSyncPromise, midViewSyncPromise]);

      const afterStaleCommits = sqliteDb
        .prepare("SELECT id, is_seen FROM threads ORDER BY id ASC")
        .all() as Array<{ id: number; is_seen: number }>;
      // 7001 stays read; 7002 (never locally viewed) still updates to unread
      expect(afterStaleCommits).toEqual([
        { id: 7001, is_seen: 1 },
        { id: 7002, is_seen: 0 },
      ]);

      // 6. A fresh sync starting AFTER sendThreadViewed completed can mark 7001 unread
      await runtime.runPromise(syncCoursePage(42));
      const afterFreshSync = sqliteDb
        .prepare("SELECT is_seen FROM threads WHERE id = 7001")
        .get() as { is_seen: number };
      expect(afterFreshSync.is_seen).toBe(0);
    } finally {
      releaseMarkViewed();
      releaseStaleSync();
      releaseMidViewSync();
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("sendThreadViewed skips server request on stale session epoch but still calls server on DB error", async () => {
    let releaseBlocker!: () => void;
    const blockerGate = new Promise<void>((resolve) => {
      releaseBlocker = resolve;
    });
    let blockNextInsert = true;
    let failNextUpdate = false;

    const { db, sqliteDb } = createNodeDrizzleDb({
      onExecute: async (sqlText) => {
        if (
          blockNextInsert &&
          /insert/i.test(sqlText) &&
          /threads/i.test(sqlText)
        ) {
          blockNextInsert = false;
          await blockerGate;
        }
        if (
          failNextUpdate &&
          /update/i.test(sqlText) &&
          /threads/i.test(sqlText)
        ) {
          failNextUpdate = false;
          throw new Error("Simulated SQLite failure");
        }
      },
    });

    const { service: session, layer: sessionLayer } = makeTestSessionLayer({
      apiKey: "account-a-key",
    });
    const viewedRequests: Array<{ threadId: number; apiKey: string | null }> =
      [];
    const edApiClientLayer = makeMockEdApiClientLayer({
      markThreadViewed: (threadId) =>
        Effect.gen(function* () {
          const apiKey = yield* session.getOptionalApiKey();
          viewedRequests.push({ threadId, apiKey });
          return true;
        }),
    });

    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );

    try {
      // Hold writeSemaphore via a blocked insert
      const holdPromise = runtime.runPromise(
        ThreadStore.use((store) =>
          store.upsertThreads(42, [makeApiThread(42, 8001, 1)]),
        ),
      );
      await new Promise((r) => setTimeout(r, 15));

      // Queue sendThreadViewed under Account A's epoch while semaphore is held
      const staleViewedPromise = runtime.runPromise(sendThreadViewed(8001));
      await new Promise((r) => setTimeout(r, 15));

      // Switch to Account B before markThreadSeen acquires the semaphore
      await runtime.runPromise(session.setApiKey("account-b-key"));
      releaseBlocker();
      await holdPromise;

      const staleResult = await staleViewedPromise;
      expect(staleResult).toBe(false);
      expect(viewedRequests).toEqual([]);

      // When local DB write fails under the current epoch, server request still runs
      failNextUpdate = true;
      const dbErrResult = await runtime.runPromise(sendThreadViewed(8001));
      expect(dbErrResult).toBe(true);
      expect(viewedRequests).toEqual([
        { threadId: 8001, apiKey: "account-b-key" },
      ]);
    } finally {
      releaseBlocker();
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("separate foreground and background ThreadStore runtimes share SQLite read-state watermarks", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: fgSessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });
    const { layer: bgSessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });

    let bgSync1StartedResolve!: () => void;
    const bgSync1Started = new Promise<void>((resolve) => {
      bgSync1StartedResolve = resolve;
    });
    let releaseBgSync1!: () => void;
    const bgSync1Gate = new Promise<void>((resolve) => {
      releaseBgSync1 = resolve;
    });
    let bgCalls = 0;

    const fgRuntime = makeAppRuntime(
      makeAppLayer({
        db,
        sessionLayer: fgSessionLayer,
        edApiClientLayer: makeMockEdApiClientLayer({
          markThreadViewed: () => Effect.succeed(true),
        }),
      }),
    );
    const bgRuntime = makeAppRuntime(
      makeAppLayer({
        db,
        sessionLayer: bgSessionLayer,
        edApiClientLayer: makeMockEdApiClientLayer({
          getThreads: () => {
            bgCalls += 1;
            if (bgCalls === 1) {
              return Effect.promise(async () => {
                bgSync1StartedResolve();
                await bgSync1Gate;
                return {
                  threads: [makeApiThread(42, 9001, 1, { is_seen: false })],
                  users: [],
                };
              });
            }
            return Effect.succeed({
              threads: [makeApiThread(42, 9001, 1, { is_seen: false })],
              users: [],
            });
          },
        }),
      }),
    );

    try {
      await fgRuntime.runPromise(
        ThreadStore.use((store) =>
          store.upsertThreads(42, [
            makeApiThread(42, 9001, 1, { is_seen: false }),
          ]),
        ),
      );

      // Background runtime starts sync BEFORE user views thread in foreground runtime
      const bgSync1Promise = bgRuntime.runPromise(syncCoursePage(42));
      await bgSync1Started;

      // User views thread in foreground runtime
      expect(await fgRuntime.runPromise(sendThreadViewed(9001))).toBe(true);

      // Stale background sync commits after foreground view -> row must stay read
      releaseBgSync1();
      await bgSync1Promise;
      const afterStaleBg = sqliteDb
        .prepare("SELECT is_seen FROM threads WHERE id = 9001")
        .get() as { is_seen: number };
      expect(afterStaleBg.is_seen).toBe(1);

      // Fresh background sync starting AFTER foreground view applies unread update
      await bgRuntime.runPromise(syncCoursePage(42));
      const afterFreshBg = sqliteDb
        .prepare("SELECT is_seen FROM threads WHERE id = 9001")
        .get() as { is_seen: number };
      expect(afterFreshBg.is_seen).toBe(0);
    } finally {
      releaseBgSync1();
      await fgRuntime.dispose();
      await bgRuntime.dispose();
      sqliteDb.close();
    }
  });

  test("overlapping read-state syncs do not let older true overwrite newer false or let held unread overwrite later read", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });

    let heldUnreadStartedResolve!: () => void;
    const heldUnreadStarted = new Promise<void>((resolve) => {
      heldUnreadStartedResolve = resolve;
    });
    let releaseHeldUnread!: () => void;
    const heldUnreadGate = new Promise<void>((resolve) => {
      releaseHeldUnread = resolve;
    });
    let olderReadStartedResolve!: () => void;
    const olderReadStarted = new Promise<void>((resolve) => {
      olderReadStartedResolve = resolve;
    });
    let releaseOlderRead!: () => void;
    const olderReadGate = new Promise<void>((resolve) => {
      releaseOlderRead = resolve;
    });

    let callNum = 0;
    const edApiClientLayer = makeMockEdApiClientLayer({
      markThreadViewed: () => Effect.succeed(true),
      getThreads: () => {
        callNum += 1;
        if (callNum === 1) {
          // Held original unread sync started before view
          return Effect.promise(async () => {
            heldUnreadStartedResolve();
            await heldUnreadGate;
            return {
              threads: [makeApiThread(42, 9101, 1, { is_seen: false })],
              users: [],
            };
          });
        }
        if (callNum === 2) {
          // Fresh unread sync after view
          return Effect.succeed({
            threads: [makeApiThread(42, 9101, 1, { is_seen: false })],
            users: [],
          });
        }
        if (callNum === 3) {
          // Fresh read sync after fresh unread sync
          return Effect.succeed({
            threads: [makeApiThread(42, 9101, 1, { is_seen: true })],
            users: [],
          });
        }
        if (callNum === 4) {
          // Older read sync that commits after a newer unread sync
          return Effect.promise(async () => {
            olderReadStartedResolve();
            await olderReadGate;
            return {
              threads: [makeApiThread(42, 9101, 1, { is_seen: true })],
              users: [],
            };
          });
        }
        // Newer unread sync committing before call 4
        return Effect.succeed({
          threads: [makeApiThread(42, 9101, 1, { is_seen: false })],
          users: [],
        });
      },
    });

    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );

    try {
      await runtime.runPromise(
        ThreadStore.use((store) =>
          store.upsertThreads(42, [
            makeApiThread(42, 9101, 1, { is_seen: false }),
          ]),
        ),
      );

      // 1. Start original unread sync and hold it
      const heldUnreadPromise = runtime.runPromise(syncCoursePage(42));
      await heldUnreadStarted;

      // 2. View locally, apply fresh unread sync, then apply fresh read sync
      expect(await runtime.runPromise(sendThreadViewed(9101))).toBe(true);
      await runtime.runPromise(syncCoursePage(42));
      expect(
        (
          sqliteDb
            .prepare("SELECT is_seen FROM threads WHERE id = 9101")
            .get() as { is_seen: number }
        ).is_seen,
      ).toBe(0);

      await runtime.runPromise(syncCoursePage(42));
      expect(
        (
          sqliteDb
            .prepare("SELECT is_seen FROM threads WHERE id = 9101")
            .get() as { is_seen: number }
        ).is_seen,
      ).toBe(1);

      // 3. Held original unread sync arrives late -> must NOT overwrite read state
      releaseHeldUnread();
      await heldUnreadPromise;
      expect(
        (
          sqliteDb
            .prepare("SELECT is_seen FROM threads WHERE id = 9101")
            .get() as { is_seen: number }
        ).is_seen,
      ).toBe(1);

      // 4. Overlapping older read sync vs newer unread sync
      const olderReadPromise = runtime.runPromise(syncCoursePage(42));
      await olderReadStarted;

      await runtime.runPromise(syncCoursePage(42));
      expect(
        (
          sqliteDb
            .prepare("SELECT is_seen FROM threads WHERE id = 9101")
            .get() as { is_seen: number }
        ).is_seen,
      ).toBe(0);

      // Older read sync commits late -> must NOT overwrite newer unread state
      releaseOlderRead();
      await olderReadPromise;
      expect(
        (
          sqliteDb
            .prepare("SELECT is_seen FROM threads WHERE id = 9101")
            .get() as { is_seen: number }
        ).is_seen,
      ).toBe(0);
    } finally {
      releaseHeldUnread();
      releaseOlderRead();
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("preserves view protection if confirmation SQLite UPDATE fails transiently", async () => {
    let failConfirmationUpdate = false;
    const { db, sqliteDb } = createNodeDrizzleDb({
      onExecute: async (sqlText) => {
        if (failConfirmationUpdate && /^\s*update\s+"threads"/i.test(sqlText)) {
          failConfirmationUpdate = false;
          throw new Error("Simulated confirmation SQLite failure");
        }
      },
    });
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });

    let markViewedStartedResolve!: () => void;
    const markViewedStarted = new Promise<void>((resolve) => {
      markViewedStartedResolve = resolve;
    });
    let releaseMarkViewed!: () => void;
    const markViewedGate = new Promise<void>((resolve) => {
      releaseMarkViewed = resolve;
    });
    let midSyncStartedResolve!: () => void;
    const midSyncStarted = new Promise<void>((resolve) => {
      midSyncStartedResolve = resolve;
    });
    let releaseMidSync!: () => void;
    const midSyncGate = new Promise<void>((resolve) => {
      releaseMidSync = resolve;
    });

    const edApiClientLayer = makeMockEdApiClientLayer({
      markThreadViewed: () =>
        Effect.promise(async () => {
          markViewedStartedResolve();
          await markViewedGate;
          return true;
        }),
      getThreads: () =>
        Effect.promise(async () => {
          midSyncStartedResolve();
          await midSyncGate;
          return {
            threads: [makeApiThread(42, 9201, 1, { is_seen: false })],
            users: [],
          };
        }),
    });

    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );

    try {
      await runtime.runPromise(
        ThreadStore.use((store) =>
          store.upsertThreads(42, [
            makeApiThread(42, 9201, 1, { is_seen: false }),
          ]),
        ),
      );

      // Start view; local markThreadSeen succeeds, server request is in flight
      const viewPromise = runtime.runPromise(sendThreadViewed(9201));
      await markViewedStarted;

      // Start an unread sync while api.markThreadViewed is still in flight
      const midSyncPromise = runtime.runPromise(syncCoursePage(42));
      await midSyncStarted;

      // Inject failure on the post-confirmation UPDATE threads
      failConfirmationUpdate = true;
      releaseMarkViewed();
      expect(await viewPromise).toBe(true);

      // SQLite recovers; held mid-view unread sync commits -> must stay read
      releaseMidSync();
      await midSyncPromise;
      const row = sqliteDb
        .prepare("SELECT is_seen FROM threads WHERE id = 9201")
        .get() as { is_seen: number };
      expect(row.is_seen).toBe(1);
    } finally {
      releaseMarkViewed();
      releaseMidSync();
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("EdApiClient maps HTTP status codes and inline errors to unified tagged errors", async () => {
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "tok" });
    const runWithResponse = async (
      status: number,
      body: unknown,
      effectFn: Effect.Effect<unknown, unknown, EdApiClient>,
    ) => {
      const httpLayer = Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request) =>
          Effect.sync(() =>
            HttpClientResponse.fromWeb(
              request,
              new Response(JSON.stringify(body), {
                status,
                headers: { "content-type": "application/json" },
              }),
            ),
          ),
        ),
      );
      const layer = EdApiClientLayer.pipe(
        Layer.provide(Layer.merge(httpLayer, sessionLayer)),
      );
      try {
        await Effect.runPromise(effectFn.pipe(Effect.provide(layer)));
        return null;
      } catch (err) {
        return err;
      }
    };

    const err401 = await runWithResponse(
      401,
      { message: "Unauthorized" },
      EdApiClient.use((api) => api.getUserAndCourses()),
    );
    expect(err401).toBeInstanceOf(AuthError);
    expect((err401 as AuthError)._tag).toBe("AuthError");
    expect((err401 as AuthError).status).toBe(401);

    const err403 = await runWithResponse(
      403,
      { message: "Forbidden" },
      EdApiClient.use((api) => api.getThreads(10)),
    );
    expect(err403).toBeInstanceOf(AccessError);
    expect(isAccessError(err403)).toBe(true);

    const errInline = await runWithResponse(
      200,
      { code: "unknown", message: "Forbidden" },
      EdApiClient.use((api) => api.getThreads(10)),
    );
    expect(errInline).toBeInstanceOf(AccessError);
    expect(isAccessError(errInline)).toBe(true);

    const err503 = await runWithResponse(
      503,
      { message: "Service Unavailable" },
      EdApiClient.use((api) => api.getThreads(10)),
    );
    expect(err503).toBeInstanceOf(NetworkError);
    expect(isNetworkError(err503)).toBe(true);
    expect((err503 as NetworkError).status).toBe(503);
  });

  test("useRecentThreads filters out archived courses and interrupts in-flight sync on unmount", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });

    const requestedCourseIds: number[] = [];
    let interrupted = false;

    const edApiClientLayer = makeMockEdApiClientLayer({
      getThreads: (courseId) => {
        requestedCourseIds.push(courseId);
        if (courseId === 101) {
          return Effect.never.pipe(
            Effect.onInterrupt(() =>
              Effect.sync(() => {
                interrupted = true;
              }),
            ),
          );
        }
        return Effect.succeed({ threads: [], users: [] });
      },
    });

    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <DbContext.Provider value={db}>
        <AppRuntimeProvider runtime={runtime}>{children}</AppRuntimeProvider>
      </DbContext.Provider>
    );

    try {
      const { unmount } = await renderHook(
        () =>
          useRecentThreads(
            [
              { id: 101, status: "active" },
              { id: 202, status: "archived" },
              { id: 303, status: "active" },
            ],
            5,
          ),
        { wrapper },
      );

      await waitFor(() => {
        expect([...requestedCourseIds].sort((a, b) => a - b)).toEqual([
          101, 303,
        ]);
      });
      expect(interrupted).toBe(false);

      await unmount();
      await new Promise((r) => setTimeout(r, 20));

      expect(interrupted).toBe(true);
    } finally {
      await runtime.dispose();
      sqliteDb.close();
    }
  });
});
