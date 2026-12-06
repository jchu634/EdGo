import { renderHook, waitFor } from "@testing-library/react-native";
import { Effect, Layer, type Schema } from "effect";
import type React from "react";
import { useThreadDetail } from "@/src/hooks/threads/useThreadDetail";
import {
  EdApiClient,
  type EdApiClientShape,
} from "@/src/lib/effect/edApiClient";
import {
  AppRuntimeProvider,
  makeAppLayer,
  makeAppRuntime,
} from "@/src/lib/effect/runtime";
import { makeTestSessionLayer } from "@/src/lib/effect/session";
import { ThreadStore } from "@/src/lib/effect/threadStore";
import type { ThreadDetailResponse } from "@/src/lib/schema";
import { clearParsedXmlCache } from "@/src/lib/threadDetailStore";
import { createNodeDrizzleDb } from "@/tests/helpers/sqliteTestDb";

function makeMockEdApiClientLayer(overrides: Partial<EdApiClientShape>) {
  const unimplemented = (name: string) => () =>
    Effect.die(new Error(`Unexpected EdApiClient.${name} call in test`));
  return Layer.succeed(EdApiClient, {
    requestJson: unimplemented("requestJson") as never,
    requestNoContent: unimplemented("requestNoContent") as never,
    getUserAndCourses: unimplemented("getUserAndCourses") as never,
    getRegion: unimplemented("getRegion") as never,
    getThreads: unimplemented("getThreads") as never,
    searchThreads: unimplemented("searchThreads") as never,
    getThreadDetail: unimplemented("getThreadDetail") as never,
    markThreadViewed: () => Effect.succeed(true),
    starThread: unimplemented("starThread") as never,
    unstarThread: unimplemented("unstarThread") as never,
    upvoteThread: unimplemented("upvoteThread") as never,
    unvoteThread: unimplemented("unvoteThread") as never,
    upvoteComment: unimplemented("upvoteComment") as never,
    unvoteComment: unimplemented("unvoteComment") as never,
    postThread: unimplemented("postThread") as never,
    editThread: unimplemented("editThread") as never,
    postComment: unimplemented("postComment") as never,
    editComment: unimplemented("editComment") as never,
    submitCodeRun: unimplemented("submitCodeRun") as never,
    ...overrides,
  });
}

let mockThreadRowState: {
  row: { isHidden?: boolean } | undefined;
  loaded: boolean;
} = {
  row: undefined,
  loaded: true,
};

jest.mock("@/src/hooks/threads/useThreadRow", () => ({
  useThreadRow: () => mockThreadRowState,
}));

jest.mock("@/src/lib/threads", () => {
  const { Effect: Eff } = require("effect");
  return {
    sendThreadViewed: () => Eff.void,
  };
});

type ThreadDetailResponseT = Schema.Schema.Type<typeof ThreadDetailResponse>;

function makeThreadDetailResponse(
  id: number,
  number: number,
): ThreadDetailResponseT {
  return {
    thread: {
      id,
      user_id: 1,
      number,
      type: "question",
      title: `Thread #${number}`,
      content: `<document version="2.0"><paragraph>Body ${number}</paragraph></document>`,
      document: `Body ${number}`,
      category: "General",
      subcategory: "",
      subsubcategory: "",
      star_count: 0,
      view_count: 1,
      unique_view_count: 1,
      vote_count: 0,
      reply_count: 0,
      is_pinned: false,
      is_answered: false,
      is_student_answered: false,
      is_staff_answered: false,
      is_anonymous: false,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: null,
      vote: 0,
      is_seen: true,
      is_starred: false,
      answers: [],
      comments: [],
    },
    users: [{ id: 1, name: "Alice", avatar: null }],
  };
}

describe("useThreadDetail non-cache-hit open path", () => {
  beforeEach(() => {
    clearParsedXmlCache();
    mockThreadRowState = { row: { isHidden: false }, loaded: true };
  });

  test("fetches a non-cache-hit thread exactly once without aborting when cache lookup settles, and renders before background SQLite upsert finishes", async () => {
    let releaseCacheRead!: () => void;
    const cacheReadGate = new Promise<void>((r) => {
      releaseCacheRead = r;
    });
    let releaseUpsert!: () => void;
    const upsertGate = new Promise<void>((r) => {
      releaseUpsert = r;
    });
    let releaseApi!: () => void;
    const apiGate = new Promise<void>((r) => {
      releaseApi = r;
    });

    const { db, sqliteDb } = createNodeDrizzleDb({
      onExecute: async (sqlText) => {
        if (/select/i.test(sqlText) && /thread_details/i.test(sqlText)) {
          await cacheReadGate;
        }
        if (/insert/i.test(sqlText) && /thread_details/i.test(sqlText)) {
          await upsertGate;
        }
      },
    });

    let getThreadDetailStarts = 0;
    let getThreadDetailInterrupts = 0;
    const detail = makeThreadDetailResponse(500, 42);

    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "tok" });
    const edApiClientLayer = makeMockEdApiClientLayer({
      getThreadDetail: () =>
        Effect.callback<ThreadDetailResponseT>((resume) => {
          getThreadDetailStarts += 1;
          let active = true;
          void apiGate.then(() => {
            if (active) resume(Effect.succeed(detail));
          });
          return Effect.sync(() => {
            if (active) {
              active = false;
              getThreadDetailInterrupts += 1;
            }
          });
        }),
    });
    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AppRuntimeProvider runtime={runtime}>{children}</AppRuntimeProvider>
    );

    try {
      const hook = await renderHook(() => useThreadDetail(101, 42), {
        wrapper,
      });

      // API request starts immediately once rowLoaded is true
      await waitFor(() => {
        expect(getThreadDetailStarts).toBe(1);
      });

      // Cache miss settles while API request is still in-flight:
      // MUST NOT interrupt or restart the in-flight HTTP request.
      releaseCacheRead();
      await new Promise((r) => setTimeout(r, 20));
      expect(getThreadDetailStarts).toBe(1);
      expect(getThreadDetailInterrupts).toBe(0);

      // API resolves while SQLite upsert is still blocked:
      // UI MUST receive parsed data & loading=false immediately.
      releaseApi();
      await waitFor(() => {
        expect(hook.result.current.loading).toBe(false);
        expect(hook.result.current.thread?.title).toBe("Thread #42");
        expect(hook.result.current.parsedXmlMap.get("main")).toBeDefined();
      });

      // Unblock background SQLite cache write and verify it completes cleanly
      releaseUpsert();
      await runtime.runPromise(ThreadStore.use((store) => store.drainWrites()));
      const cached = await runtime.runPromise(
        ThreadStore.use((store) => store.getCachedThreadDetail(101, 42)),
      );
      expect(cached?.thread.title).toBe("Thread #42");
      expect(getThreadDetailStarts).toBe(1);
      expect(getThreadDetailInterrupts).toBe(0);

      await hook.unmount();
    } finally {
      releaseCacheRead();
      releaseApi();
      releaseUpsert();
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("hidden thread skips API fetch and clears loading once SQLite cache lookup settles", async () => {
    mockThreadRowState = { row: { isHidden: true }, loaded: true };
    const { db, sqliteDb } = createNodeDrizzleDb();
    let apiCalls = 0;

    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "tok" });
    const edApiClientLayer = makeMockEdApiClientLayer({
      getThreadDetail: () =>
        Effect.sync(() => {
          apiCalls += 1;
          return makeThreadDetailResponse(501, 43);
        }),
    });
    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AppRuntimeProvider runtime={runtime}>{children}</AppRuntimeProvider>
    );

    try {
      const hook = await renderHook(() => useThreadDetail(101, 43), {
        wrapper,
      });

      await waitFor(() => {
        expect(hook.result.current.loading).toBe(false);
      });
      expect(hook.result.current.thread).toBeNull();
      expect(apiCalls).toBe(0);

      await hook.unmount();
    } finally {
      await runtime.dispose();
      sqliteDb.close();
    }
  });
});
