const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Effect, Layer } = require("effect");
const { HttpClient, HttpClientResponse } = require("effect/http");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { loadTsModule } = require("./helpers/loadTsModule.cjs");

function loadThreadsModule() {
  const schema = loadTsModule("src/lib/schema.ts");
  return loadTsModule("src/lib/threads.ts", {
    "@/src/lib/schema": schema,
    "@/src/db/schema": { threadsTable: {} },
    "@/src/lib/storage": {
      getApiKey: async () => "test-token",
    },
  });
}

function makeThreadDetail(overrides = {}) {
  return {
    id: 42,
    number: 7,
    title: "Test thread",
    is_starred: false,
    star_count: 3,
    vote: 0,
    vote_count: 5,
    comments: [
      {
        id: 101,
        vote: 0,
        vote_count: 2,
        comments: [],
      },
    ],
    answers: [],
    ...overrides,
  };
}

function makeMockDb() {
  const updates = [];
  const db = {
    update: (table) => ({
      set: (values) => ({
        where: async (predicate) => {
          updates.push({ table, values, predicate });
          return undefined;
        },
      }),
    }),
  };
  return { db, updates };
}

test("threadPostWithRetryEffect retries HTTP 500 and fails with ThreadApiError instead of returning false", async () => {
  const threads = loadThreadsModule();
  let attempts = 0;
  const layer = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.sync(() => {
        attempts += 1;
        return HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify({ message: "Internal Server Error" }), {
            status: 500,
            headers: { "content-type": "application/json" },
          }),
        );
      }),
    ),
  );

  let caught = null;
  try {
    await Effect.runPromise(
      threads
        .threadPostWithRetryEffect("https://edstem.org/api/threads/42/star")
        .pipe(Effect.provide(layer)),
    );
  } catch (err) {
    caught = err;
  }

  assert.ok(caught);
  assert.equal(attempts, 6); // 1 initial + 5 retries
  assert.match(String(caught.message), /Internal Server Error/);
});

test("threadPostWithRetryEffect fails immediately on HTTP 403 without retrying", async () => {
  const threads = loadThreadsModule();
  let attempts = 0;
  const layer = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.sync(() => {
        attempts += 1;
        return HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify({ message: "Forbidden" }), {
            status: 403,
            headers: { "content-type": "application/json" },
          }),
        );
      }),
    ),
  );

  await assert.rejects(() =>
    Effect.runPromise(
      threads
        .threadPostWithRetryEffect("https://edstem.org/api/threads/42/upvote")
        .pipe(Effect.provide(layer)),
    ),
  );
  assert.equal(attempts, 1);
});

test("threadPostWithRetryEffect succeeds after a transient HTTP 500 followed by 204", async () => {
  const threads = loadThreadsModule();
  let attempts = 0;
  const layer = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.sync(() => {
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
      }),
    ),
  );

  const ok = await Effect.runPromise(
    threads
      .threadPostWithRetryEffect("https://edstem.org/api/threads/42/star")
      .pipe(Effect.provide(layer)),
  );
  assert.equal(ok, true);
  assert.equal(attempts, 2);
});

test("useThreadVotes rolls back UI state and skips SQLite writes on simulated HTTP 500", async () => {
  const threads = loadThreadsModule();
  const failingLayer = Layer.succeed(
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

  const { useThreadVotes } = loadTsModule("src/hooks/useThreadVotes.ts", {
    react: React,
    "drizzle-orm": { eq: (a, b) => ({ a, b }) },
    "@/src/db/schema": { threadsTable: { id: "id" } },
    "@/src/lib/threads": {
      starThread: (id) =>
        threads
          .threadPostWithRetryEffect(
            `https://edstem.org/api/threads/${id}/star`,
          )
          .pipe(Effect.provide(failingLayer)),
      unstarThread: (id) =>
        threads
          .threadPostWithRetryEffect(
            `https://edstem.org/api/threads/${id}/unstar`,
          )
          .pipe(Effect.provide(failingLayer)),
      upvoteThread: (id) =>
        threads
          .threadPostWithRetryEffect(
            `https://edstem.org/api/threads/${id}/upvote`,
          )
          .pipe(Effect.provide(failingLayer)),
      unvoteThread: (id) =>
        threads
          .threadPostWithRetryEffect(
            `https://edstem.org/api/threads/${id}/unvote`,
          )
          .pipe(Effect.provide(failingLayer)),
      upvoteComment: (id) =>
        threads
          .threadPostWithRetryEffect(
            `https://edstem.org/api/comments/${id}/upvote`,
          )
          .pipe(Effect.provide(failingLayer)),
      unvoteComment: (id) =>
        threads
          .threadPostWithRetryEffect(
            `https://edstem.org/api/comments/${id}/unvote`,
          )
          .pipe(Effect.provide(failingLayer)),
    },
  });

  const { db, updates } = makeMockDb();
  const initialThread = makeThreadDetail();
  let latest;

  function Harness({ thread }) {
    latest = useThreadVotes(thread, db, false);
    return null;
  }

  const origConsoleError = console.error;
  console.error = () => {};
  let renderer;
  try {
    await act(async () => {
      renderer = create(
        React.createElement(Harness, { thread: initialThread }),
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
      await new Promise((r) => setTimeout(r, 30));
    });

    // Rolled back to initial values and zero DB writes
    assert.equal(latest.isStarred, false);
    assert.equal(latest.starCount, 3);
    assert.equal(latest.isVoted, false);
    assert.equal(latest.voteCount, 5);
    assert.equal(latest.commentVotes.get(101), false);
    assert.equal(latest.commentVoteCounts.get(101), 2);
    assert.equal(updates.length, 0);

    // Same thread.id refreshes with new server data -> state re-syncs
    const refreshedThread = makeThreadDetail({
      is_starred: true,
      star_count: 9,
      vote: 1,
      vote_count: 11,
      comments: [{ id: 101, vote: 1, vote_count: 8, comments: [] }],
    });
    await act(async () => {
      renderer.update(
        React.createElement(Harness, { thread: refreshedThread }),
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
  }
});
