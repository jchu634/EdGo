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

const { EdApiClientLayer } = require("../src/lib/effect/edApiClient.ts");
const {
  AppRuntimeProvider,
  makeAppLayer,
  makeAppRuntime,
} = require("../src/lib/effect/runtime.ts");
const { makeTestSessionLayer } = require("../src/lib/effect/session.ts");
const { ThreadStore } = require("../src/lib/effect/threadStore.ts");
const { starThread, upvoteThread } = require("../src/lib/threads.ts");
const { useThreadVotes } = require("../src/hooks/threads/useThreadVotes.ts");

function makeEdApiLayerFromHandler(handler) {
  const httpLayer = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) => Effect.sync(() => handler(request))),
  );
  const { layer: sessionLayer } = makeTestSessionLayer({
    apiKey: "test-token",
  });
  return EdApiClientLayer.pipe(
    Layer.provide(Layer.merge(httpLayer, sessionLayer)),
  );
}

function makeThreadDetail(overrides = {}) {
  return {
    id: 42,
    user_id: 1,
    number: 7,
    type: "question",
    title: "Test thread",
    content: '<document version="2.0"><paragraph>Body</paragraph></document>',
    document: "Body",
    category: "General",
    subcategory: "",
    subsubcategory: "",
    is_starred: false,
    star_count: 3,
    view_count: 10,
    unique_view_count: 8,
    vote: 0,
    vote_count: 5,
    reply_count: 1,
    is_pinned: false,
    is_answered: false,
    is_student_answered: false,
    is_staff_answered: false,
    is_anonymous: false,
    is_seen: true,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: null,
    comments: [
      {
        id: 101,
        user_id: 2,
        course_id: 10,
        thread_id: 42,
        original_id: null,
        parent_id: null,
        editor_id: null,
        number: 1,
        type: "comment",
        kind: "normal",
        content: '<document version="2.0"><paragraph>Hi</paragraph></document>',
        document: "Hi",
        flag_count: 0,
        vote: 0,
        vote_count: 2,
        is_endorsed: false,
        is_anonymous: false,
        is_private: false,
        is_resolved: false,
        created_by_bot_id: null,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: null,
        deleted_at: null,
        anonymous_id: null,
        comments: [],
      },
    ],
    answers: [],
    ...overrides,
  };
}

test("starThread retries HTTP 500 and fails with ApiHttpError instead of returning false", async () => {
  let attempts = 0;
  const layer = makeEdApiLayerFromHandler((request) => {
    attempts += 1;
    return HttpClientResponse.fromWeb(
      request,
      new Response(JSON.stringify({ message: "Internal Server Error" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
    );
  });

  let caught = null;
  try {
    await Effect.runPromise(starThread(42).pipe(Effect.provide(layer)));
  } catch (err) {
    caught = err;
  }

  assert.ok(caught);
  assert.equal(attempts, 6); // 1 initial + 5 retries
  assert.match(String(caught.message), /Internal Server Error/);
});

test("upvoteThread fails immediately on HTTP 403 without retrying", async () => {
  let attempts = 0;
  const layer = makeEdApiLayerFromHandler((request) => {
    attempts += 1;
    return HttpClientResponse.fromWeb(
      request,
      new Response(JSON.stringify({ message: "Forbidden" }), {
        status: 403,
        headers: { "content-type": "application/json" },
      }),
    );
  });

  await assert.rejects(() =>
    Effect.runPromise(upvoteThread(42).pipe(Effect.provide(layer))),
  );
  assert.equal(attempts, 1);
});

test("starThread succeeds after a transient HTTP 500 followed by 204", async () => {
  let attempts = 0;
  const layer = makeEdApiLayerFromHandler((request) => {
    attempts += 1;
    if (attempts === 1) {
      return HttpClientResponse.fromWeb(
        request,
        new Response("", { status: 500 }),
      );
    }
    return HttpClientResponse.fromWeb(
      request,
      new Response(null, { status: 204 }),
    );
  });

  await Effect.runPromise(starThread(42).pipe(Effect.provide(layer)));
  assert.equal(attempts, 2);
});

test("useThreadVotes rolls back UI state and skips SQLite writes on simulated HTTP 500", async () => {
  const { db, sqliteDb } = await createNodeDrizzleDb();
  const { layer: sessionLayer } = makeTestSessionLayer({
    apiKey: "test-token",
  });
  const failingHttpLayer = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.sync(() =>
        HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify({ message: "Server down" }), {
            status: 500,
            headers: { "content-type": "application/json" },
          }),
        ),
      ),
    ),
  );
  const runtime = makeAppRuntime(
    makeAppLayer({ db, sessionLayer, httpClientLayer: failingHttpLayer }),
  );

  const initialThread = makeThreadDetail();
  await runtime.runPromise(
    ThreadStore.use((store) =>
      store.upsertThreads(10, [{ ...initialThread, user: null }]),
    ),
  );
  await runtime.runPromise(
    ThreadStore.use((store) =>
      store.upsertThreadDetail(10, 7, { thread: initialThread, users: [] }),
    ),
  );

  let latest;
  function Harness({ thread }) {
    latest = useThreadVotes(thread, false);
    return null;
  }

  const origConsoleError = console.error;
  console.error = () => {};
  let renderer;
  try {
    await act(async () => {
      renderer = create(
        React.createElement(
          AppRuntimeProvider,
          { runtime },
          React.createElement(Harness, { thread: initialThread }),
        ),
      );
    });

    assert.equal(latest.isStarred, false);
    assert.equal(latest.starCount, 3);
    assert.equal(latest.isVoted, false);
    assert.equal(latest.voteCount, 5);
    assert.equal(latest.commentVotes.get(101), false);
    assert.equal(latest.commentVoteCounts.get(101), 2);

    await act(async () => {
      latest.toggleStar();
      latest.toggleVote();
      latest.toggleCommentVote(101, false);
      await new Promise((r) => setTimeout(r, 40));
    });

    // Rolled back to initial values and SQLite row unchanged
    assert.equal(latest.isStarred, false);
    assert.equal(latest.starCount, 3);
    assert.equal(latest.isVoted, false);
    assert.equal(latest.voteCount, 5);
    assert.equal(latest.commentVotes.get(101), false);
    assert.equal(latest.commentVoteCounts.get(101), 2);

    const row = sqliteDb
      .prepare(
        "SELECT is_starred, star_count, is_voted, vote_count FROM threads WHERE id = 42",
      )
      .get();
    assert.equal(row.is_starred, 0);
    assert.equal(row.star_count, 3);
    assert.equal(row.is_voted, 0);
    assert.equal(row.vote_count, 5);

    // Same thread.id refreshes with new server data -> state re-syncs
    const refreshedThread = makeThreadDetail({
      is_starred: true,
      star_count: 9,
      vote: 1,
      vote_count: 11,
      comments: [
        {
          ...initialThread.comments[0],
          vote: 1,
          vote_count: 8,
        },
      ],
    });
    await act(async () => {
      renderer.update(
        React.createElement(
          AppRuntimeProvider,
          { runtime },
          React.createElement(Harness, { thread: refreshedThread }),
        ),
      );
    });

    assert.equal(latest.isStarred, true);
    assert.equal(latest.starCount, 9);
    assert.equal(latest.isVoted, true);
    assert.equal(latest.voteCount, 11);
    assert.equal(latest.commentVotes.get(101), true);
    assert.equal(latest.commentVoteCounts.get(101), 8);
  } finally {
    console.error = origConsoleError;
    if (renderer) {
      act(() => renderer.unmount());
    }
    await runtime.dispose();
    sqliteDb.close();
  }
});
