import { act, renderHook, waitFor } from "@testing-library/react-native";
import { Effect, Layer } from "effect";
import {
  HttpClient,
  type HttpClientRequest,
  HttpClientResponse,
} from "effect/http";
import type React from "react";
import { useThreadVotes } from "@/src/hooks/threads/useThreadVotes";
import { EdApiClientLayer } from "@/src/lib/effect/edApiClient";
import {
  AppRuntimeProvider,
  makeAppLayer,
  makeAppRuntime,
} from "@/src/lib/effect/runtime";
import { makeTestSessionLayer } from "@/src/lib/effect/session";
import { ThreadStore } from "@/src/lib/effect/threadStore";
import type { ThreadDetail } from "@/src/lib/thread-detail";
import { starThread, upvoteThread } from "@/src/lib/threads";
import { createNodeDrizzleDb } from "@/tests/helpers/sqliteTestDb";

function makeEdApiLayerFromHandler(
  handler: (
    request: HttpClientRequest.HttpClientRequest,
  ) => HttpClientResponse.HttpClientResponse,
) {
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

function makeThreadDetail(overrides: Partial<ThreadDetail> = {}): ThreadDetail {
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

describe("thread votes & stars", () => {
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

    await expect(
      Effect.runPromise(starThread(42).pipe(Effect.provide(layer))),
    ).rejects.toThrow(/Internal Server Error/);
    expect(attempts).toBe(6); // 1 initial + 5 retries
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

    await expect(
      Effect.runPromise(upvoteThread(42).pipe(Effect.provide(layer))),
    ).rejects.toThrow(/Forbidden/);
    expect(attempts).toBe(1);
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
    expect(attempts).toBe(2);
  });

  test("useThreadVotes rolls back UI state and skips SQLite writes on simulated HTTP 500", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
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

    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AppRuntimeProvider runtime={runtime}>{children}</AppRuntimeProvider>
    );

    try {
      const { result, rerender, unmount } = await renderHook(
        ({ thread }: { thread: ThreadDetail }) => useThreadVotes(thread, false),
        { initialProps: { thread: initialThread }, wrapper },
      );

      expect(result.current.isStarred).toBe(false);
      expect(result.current.starCount).toBe(3);
      expect(result.current.isVoted).toBe(false);
      expect(result.current.voteCount).toBe(5);
      expect(result.current.commentVotes.get(101)).toBe(false);
      expect(result.current.commentVoteCounts.get(101)).toBe(2);

      await act(async () => {
        result.current.toggleStar();
        result.current.toggleVote();
        result.current.toggleCommentVote(101, false);
        await new Promise((r) => setTimeout(r, 40));
      });

      // Rolled back to initial values and SQLite row unchanged
      await waitFor(() => {
        expect(result.current.isStarred).toBe(false);
        expect(result.current.starCount).toBe(3);
        expect(result.current.isVoted).toBe(false);
        expect(result.current.voteCount).toBe(5);
        expect(result.current.commentVotes.get(101)).toBe(false);
        expect(result.current.commentVoteCounts.get(101)).toBe(2);
      });

      const row = sqliteDb
        .prepare(
          "SELECT is_starred, star_count, is_voted, vote_count FROM threads WHERE id = 42",
        )
        .get() as {
        is_starred: number;
        star_count: number;
        is_voted: number;
        vote_count: number;
      };
      expect(row).toEqual({
        is_starred: 0,
        star_count: 3,
        is_voted: 0,
        vote_count: 5,
      });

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
      await rerender({ thread: refreshedThread });

      expect(result.current.isStarred).toBe(true);
      expect(result.current.starCount).toBe(9);
      expect(result.current.isVoted).toBe(true);
      expect(result.current.voteCount).toBe(11);
      expect(result.current.commentVotes.get(101)).toBe(true);
      expect(result.current.commentVoteCounts.get(101)).toBe(8);

      await unmount();
    } finally {
      errorSpy.mockRestore();
      await runtime.dispose();
      sqliteDb.close();
    }
  });
});
