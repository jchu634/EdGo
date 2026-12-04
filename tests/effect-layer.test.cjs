const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Effect, Layer } = require("effect");
const { HttpClient, HttpClientResponse } = require("effect/http");
const React = require("react");
const { act, create } = require("react-test-renderer");
const {
  createNodeDrizzleDb,
  registerEffectTestHooks,
} = require("./helpers/effectTestEnv.cjs");

registerEffectTestHooks();

const {
  EdApiClient,
  EdApiClientLayer,
} = require("../src/lib/effect/edApiClient.ts");
const {
  AccessError,
  ApiHttpError,
  AuthError,
  NetworkError,
  isAccessError,
  isNetworkError,
} = require("../src/lib/effect/errors.ts");
const {
  AppRuntimeProvider,
  makeAppLayer,
  makeAppRuntime,
} = require("../src/lib/effect/runtime.ts");
const { makeTestSessionLayer } = require("../src/lib/effect/session.ts");
const { ThreadStore } = require("../src/lib/effect/threadStore.ts");
const { DbContext } = require("../src/providers/dbProvider.tsx");
const { syncCoursePage } = require("../src/lib/threads.ts");
const {
  submitWithDraftFallbackEffect,
  postThread,
} = require("../src/lib/mutations.ts");
const {
  syncRecentThreadsProgram,
  useRecentThreads,
} = require("../src/hooks/useRecentThreads.ts");

function makeApiThread(_courseId, id, number, overrides = {}) {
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

function makeThreadDetailResponse(courseId, id, number) {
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

function makeMockEdApiClientLayer(overrides = {}) {
  const unimplemented = (name) => () =>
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
  };
  return Layer.succeed(EdApiClient, mock);
}

test("syncCoursePage persists threads into real node:sqlite ThreadStore and marks omitted range threads hidden", async () => {
  const { db, sqliteDb } = await createNodeDrizzleDb();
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
      // Second sync omits thread #2 (deleted/made private on server)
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
    assert.equal(first.threadCount, 3);
    assert.equal(first.nextOffset, 100);
    assert.equal(first.endOfPages, false);

    const second = await runtime.runPromise(syncCoursePage(42, { offset: 0 }));
    assert.equal(second.threadCount, 2);

    const rows = sqliteDb
      .prepare("SELECT id, number, is_hidden FROM threads ORDER BY number ASC")
      .all();
    assert.deepEqual(
      rows.map((r) => ({ id: r.id, number: r.number, is_hidden: r.is_hidden })),
      [
        { id: 1001, number: 1, is_hidden: 0 },
        { id: 1002, number: 2, is_hidden: 1 },
        { id: 1003, number: 3, is_hidden: 0 },
      ],
    );
  } finally {
    await runtime.dispose();
    sqliteDb.close();
  }
});

test("syncCoursePage treats AccessError as endOfPages without throwing", async () => {
  const { db, sqliteDb } = await createNodeDrizzleDb();
  const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });
  const edApiClientLayer = makeMockEdApiClientLayer({
    getThreads: () =>
      Effect.fail(new AccessError({ message: "Forbidden", status: 403 })),
  });

  const runtime = makeAppRuntime(
    makeAppLayer({ db, sessionLayer, edApiClientLayer }),
  );
  try {
    const result = await runtime.runPromise(syncCoursePage(99, { offset: 0 }));
    assert.deepEqual(result, {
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
  const { db, sqliteDb } = await createNodeDrizzleDb();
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

  const sampleDraft = {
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
    const retries = [];
    const deleted = [];
    const saved = [];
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

    assert.equal(outcome.status, "succeeded");
    assert.equal(outcome.result.thread.id, 777);
    assert.equal(attempts, 3);
    assert.deepEqual(retries, [1, 2]);
    assert.deepEqual(deleted, [sampleDraft.key]);
    assert.equal(saved.length, 0);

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
    assert.equal(failedOutcome.status, "failed");
    assert.equal(apiAttempts, 1);
    assert.equal(saved.length, 0);
  } finally {
    await runtime.dispose();
    sqliteDb.close();
  }
});

test("syncRecentThreadsProgram bounds concurrency to 4, skips inaccessible courses, and persists threads to SQLite", async () => {
  const { db, sqliteDb } = await createNodeDrizzleDb();
  const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });

  let inFlight = 0;
  let maxInFlight = 0;
  const fetchedCourses = [];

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
        catch: (err) => err,
      }),
  });

  const runtime = makeAppRuntime(
    makeAppLayer({ db, sessionLayer, edApiClientLayer }),
  );
  const origWarn = console.warn;
  console.warn = () => {};
  try {
    const courseIds = [1, 2, 3, 4, 5, 6, 7, 8];
    const valid = await runtime.runPromise(
      syncRecentThreadsProgram(courseIds, 5),
    );
    assert.equal(valid, true);
    assert.ok(
      maxInFlight <= 4,
      `Expected concurrency <= 4, got ${maxInFlight}`,
    );
    assert.equal(fetchedCourses.length, 8);

    const rows = sqliteDb
      .prepare("SELECT course_id FROM threads ORDER BY course_id ASC")
      .all();
    assert.deepEqual(
      rows.map((r) => r.course_id),
      [1, 2, 4, 5, 6, 7, 8],
    );
  } finally {
    console.warn = origWarn;
    await runtime.dispose();
    sqliteDb.close();
  }
});

test("ThreadStore clearAll serializes behind Semaphore(1) and prevents sign-out DB write races", async () => {
  let batch1Started;
  let releaseBatch1;
  const batch1Gate = new Promise((r) => {
    batch1Started = r;
  });
  const batch1Resume = new Promise((r) => {
    releaseBatch1 = r;
  });

  let insertCount = 0;
  const { db, sqliteDb } = await createNodeDrizzleDb({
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
    // Seed a cached thread detail row too
    await runtime.runPromise(
      ThreadStore.use((store) =>
        store.upsertThreadDetail(42, 1, makeThreadDetailResponse(42, 5001, 1)),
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

    // Trigger sign-out clearAll while batch 1 holds the semaphore permit
    let clearFinished = false;
    const clearPromise = runtime
      .runPromise(ThreadStore.use((store) => store.clearAll()))
      .then(() => {
        clearFinished = true;
      });

    await new Promise((r) => setTimeout(r, 15));
    // clearAll MUST wait for batch 1 to finish before running DELETE
    assert.equal(clearFinished, false);

    releaseBatch1();

    const [wrote] = await Promise.all([upsertPromise, clearPromise]);
    assert.equal(wrote, false);
    assert.equal(insertCount, 1); // Batches 2 & 3 were aborted after epoch bump

    const threadsCount = sqliteDb
      .prepare("SELECT COUNT(*) as c FROM threads")
      .get().c;
    const detailsCount = sqliteDb
      .prepare("SELECT COUNT(*) as c FROM thread_details")
      .get().c;
    assert.equal(threadsCount, 0);
    assert.equal(detailsCount, 0);
  } finally {
    await runtime.dispose();
    sqliteDb.close();
  }
});

test("ThreadStore persists star, thread vote, and comment vote to both threads and thread_details", async () => {
  const { db, sqliteDb } = await createNodeDrizzleDb();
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
        store.upsertThreadDetail(42, 1, makeThreadDetailResponse(42, 5001, 1)),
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
      .get();
    assert.deepEqual(
      {
        is_starred: threadRow.is_starred,
        star_count: threadRow.star_count,
        is_voted: threadRow.is_voted,
        vote_count: threadRow.vote_count,
      },
      { is_starred: 1, star_count: 2, is_voted: 1, vote_count: 3 },
    );

    const cached = await runtime.runPromise(
      ThreadStore.use((store) => store.getCachedThreadDetail(42, 1)),
    );
    assert.equal(cached.thread.is_starred, true);
    assert.equal(cached.thread.star_count, 2);
    assert.equal(cached.thread.vote, 1);
    assert.equal(cached.thread.vote_count, 3);
    assert.equal(cached.thread.comments[0].vote, 1);
    assert.equal(cached.thread.comments[0].vote_count, 4);
  } finally {
    await runtime.dispose();
    sqliteDb.close();
  }
});

test("EdApiClient maps HTTP status codes and inline errors to unified tagged errors", async () => {
  const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "tok" });
  const runWithResponse = async (status, body, effectFn) => {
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
  assert.ok(err401 instanceof AuthError);
  assert.equal(err401._tag, "AuthError");
  assert.equal(err401.status, 401);

  const err403 = await runWithResponse(
    403,
    { message: "Forbidden" },
    EdApiClient.use((api) => api.getThreads(10)),
  );
  assert.ok(err403 instanceof AccessError);
  assert.equal(isAccessError(err403), true);

  const errInline = await runWithResponse(
    200,
    { code: "unknown", message: "Forbidden" },
    EdApiClient.use((api) => api.getThreads(10)),
  );
  assert.ok(errInline instanceof AccessError);
  assert.equal(isAccessError(errInline), true);

  const err503 = await runWithResponse(
    503,
    { message: "Service Unavailable" },
    EdApiClient.use((api) => api.getThreads(10)),
  );
  assert.ok(err503 instanceof NetworkError);
  assert.equal(isNetworkError(err503), true);
  assert.equal(err503.status, 503);
});

test("useRecentThreads filters out archived courses and interrupts in-flight sync on unmount", async () => {
  const { db, sqliteDb } = await createNodeDrizzleDb();
  const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "key-1" });

  const requestedCourseIds = [];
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

  function Harness({ courses }) {
    useRecentThreads(courses, 5);
    return null;
  }

  let renderer;
  try {
    await act(async () => {
      renderer = create(
        React.createElement(
          DbContext.Provider,
          { value: db },
          React.createElement(
            AppRuntimeProvider,
            { runtime },
            React.createElement(Harness, {
              courses: [
                { id: 101, status: "active" },
                { id: 202, status: "archived" },
                { id: 303, status: "active" },
              ],
            }),
          ),
        ),
      );
      await new Promise((r) => setTimeout(r, 20));
    });

    assert.deepEqual(
      requestedCourseIds.sort((a, b) => a - b),
      [101, 303],
    );
    assert.equal(interrupted, false);

    await act(async () => {
      renderer.unmount();
      renderer = null;
      await new Promise((r) => setTimeout(r, 20));
    });

    assert.equal(interrupted, true);
  } finally {
    if (renderer) {
      act(() => renderer.unmount());
    }
    await runtime.dispose();
    sqliteDb.close();
  }
});
