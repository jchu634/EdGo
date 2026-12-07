import {
  act,
  render,
  renderHook,
  waitFor,
} from "@testing-library/react-native";
import { Effect, Layer, type Schema } from "effect";
import type React from "react";
import { useThreadsDbQuery } from "@/src/hooks/threads/useThreadsDbQuery";
import { useThreadVotes } from "@/src/hooks/threads/useThreadVotes";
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
import type { ThreadDetailResponse, ThreadUser } from "@/src/lib/schema";
import type { ThreadDetail } from "@/src/lib/thread-detail";
import { syncCoursePage } from "@/src/lib/threads";
import {
  AuthSessionProvider,
  useAuthSession,
} from "@/src/providers/authSessionProvider";
import { DbContext } from "@/src/providers/dbProvider";
import { createNodeDrizzleDb } from "@/tests/helpers/sqliteTestDb";

// Execute Drizzle queries passed to `useLiveQuery` directly against the real
// in-memory `node:sqlite` DB so hook integration tests verify real SQL results.
jest.mock("drizzle-orm/expo-sqlite/async", () => {
  const ReactMod = require("react");
  const actual = jest.requireActual("drizzle-orm/expo-sqlite/async");
  return {
    ...actual,
    useLiveQuery: (query: Promise<unknown>, deps: unknown[] = []) => {
      const [state, setState] = ReactMod.useState({
        data: [] as unknown[],
        error: undefined as Error | undefined,
        updatedAt: undefined as Date | undefined,
      });

      const depsKey = JSON.stringify(deps);
      ReactMod.useEffect(() => {
        let cancelled = false;
        Promise.resolve(query)
          .then((rows) => {
            if (!cancelled) {
              setState({
                data: Array.isArray(rows) ? rows : [],
                error: undefined,
                updatedAt: new Date(),
              });
            }
          })
          .catch((err) => {
            if (!cancelled) {
              setState({
                data: [],
                error: err instanceof Error ? err : new Error(String(err)),
                updatedAt: undefined,
              });
            }
          });
        return () => {
          cancelled = true;
        };
      }, [depsKey]);

      return state;
    },
  };
});

jest.mock("expo-font", () => ({
  useFonts: () => [true, null],
}));

jest.mock("@/src/lib/widgets", () => ({
  clearAndroidWidgetSession: jest.fn(() => true),
  reconcileLastNotifiedTimestamp: jest.fn(() => 0),
  syncWidgetConfig: jest.fn(),
  refreshAndroidWidgets: jest.fn(),
}));

jest.mock("@/src/lib/drafts", () => ({
  clearAllDrafts: jest.fn(),
}));

const mockSecureKeyState = { value: "initial-account-key" as string | null };
jest.mock("@/src/lib/storage", () => ({
  initStorage: jest.fn(async () => {}),
  getApiKey: jest.fn(async () => mockSecureKeyState.value),
  setApiKey: jest.fn(async (next: string) => {
    mockSecureKeyState.value = next;
  }),
  clearApiKey: jest.fn(async () => {
    mockSecureKeyState.value = null;
  }),
  clearCourseCache: jest.fn(),
  clearLastNotifiedTimestamp: jest.fn(),
  clearUserProfile: jest.fn(),
  getThemePreference: jest.fn(() => "system"),
  isPendingWidgetSessionReset: jest.fn(() => false),
  setPendingWidgetSessionReset: jest.fn(),
}));

type ApiThreadUser = Schema.Schema.Type<typeof ThreadUser>;
type ThreadDetailResponseT = Schema.Schema.Type<typeof ThreadDetailResponse>;

function makeApiThread(
  id: number,
  number: number,
  overrides: Partial<ApiThreadUser> = {},
): ApiThreadUser {
  return {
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
    star_count: 1,
    view_count: 10,
    unique_view_count: 8,
    vote_count: 2,
    reply_count: 0,
    is_pinned: false,
    is_answered: false,
    is_student_answered: false,
    is_staff_answered: false,
    is_anonymous: false,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: null,
    is_starred: false,
    vote: 0,
    is_seen: false,
    user: { id: 1, name: "Alice", avatar: null },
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
      ...makeApiThread(id, number),
      comments: [
        {
          id: 901,
          user_id: 2,
          course_id: courseId,
          thread_id: id,
          original_id: null,
          parent_id: null,
          editor_id: null,
          number: 1,
          type: "comment",
          kind: "normal",
          content:
            '<document version="2.0"><paragraph>Reply</paragraph></document>',
          document: "Reply",
          flag_count: 0,
          vote_count: 4,
          is_endorsed: false,
          is_anonymous: false,
          is_private: false,
          is_resolved: false,
          created_by_bot_id: null,
          created_at: "2026-12-01T00:10:00Z",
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
      { id: 1, name: "Alice", avatar: null },
      { id: 2, name: "Bob", avatar: null },
    ],
  };
}

function makeMockEdApiClientLayer(overrides: Partial<EdApiClientShape> = {}) {
  const unimplemented = (name: string) => () =>
    Effect.die(new Error(`Unimplemented mock EdApiClient.${name}`));
  return Layer.succeed(EdApiClient, {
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
  } as EdApiClientShape);
}

describe("hooks & auth integration coverage", () => {
  beforeEach(() => {
    mockSecureKeyState.value = "initial-account-key";
  });

  test("useThreadsDbQuery splits pinned vs regular, filters by category, and keeps only opened hidden threads", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "tok" });
    const runtime = makeAppRuntime(
      makeAppLayer({
        db,
        sessionLayer,
        edApiClientLayer: makeMockEdApiClientLayer(),
      }),
    );

    try {
      await runtime.runPromise(
        ThreadStore.use((store) =>
          store.upsertThreads(101, [
            makeApiThread(1, 1, {
              title: "Pinned General",
              category: "General",
              is_pinned: true,
            }),
            makeApiThread(2, 2, {
              title: "Regular Lab",
              category: "Labs",
            }),
            makeApiThread(3, 3, {
              title: "Hidden Opened",
              category: "General",
            }),
            makeApiThread(4, 4, {
              title: "Hidden Ghost",
              category: "General",
            }),
          ]),
        ),
      );
      // Mark threads #3 and #4 as hidden; only #3 has a cached thread_details row
      sqliteDb.exec("UPDATE threads SET is_hidden = 1 WHERE id IN (3, 4)");
      await runtime.runPromise(
        ThreadStore.use((store) =>
          store.upsertThreadDetail(101, 3, makeThreadDetailResponse(101, 3, 3)),
        ),
      );

      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <DbContext.Provider value={db}>{children}</DbContext.Provider>
      );

      const { result, rerender, unmount } = await renderHook(
        ({ courseId, category }: { courseId: number; category?: string }) =>
          useThreadsDbQuery(courseId, category),
        {
          initialProps: {
            courseId: 101,
            category: undefined as string | undefined,
          },
          wrapper,
        },
      );

      await waitFor(() => {
        expect(result.current.threads).toHaveLength(3);
      });
      expect(result.current.pinnedThreads.map((t) => t.id)).toEqual([1]);
      expect(result.current.regularThreads.map((t) => t.id)).toEqual([3, 2]);
      // Ghost thread #4 is excluded by SQL EXISTS
      expect(result.current.threads.map((t) => t.id)).not.toContain(4);

      // Filter by category "Labs"
      await rerender({ courseId: 101, category: "Labs" });
      await waitFor(() => {
        expect(result.current.threads.map((t) => t.id)).toEqual([2]);
      });
      expect(result.current.pinnedThreads).toHaveLength(0);
      expect(result.current.regularThreads).toHaveLength(1);

      await unmount();
    } finally {
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("useThreadVotes persists happy-path star/vote/comment-vote to SQLite and blocks writes when offline", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "tok" });
    const apiCalls: string[] = [];
    const edApiClientLayer = makeMockEdApiClientLayer({
      starThread: (id) =>
        Effect.sync(() => {
          apiCalls.push(`star:${id}`);
        }),
      upvoteThread: (id) =>
        Effect.sync(() => {
          apiCalls.push(`upvote:${id}`);
        }),
      upvoteComment: (id) =>
        Effect.sync(() => {
          apiCalls.push(`comment:${id}`);
        }),
    });
    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );

    const detail = makeThreadDetailResponse(101, 50, 5);
    await runtime.runPromise(
      ThreadStore.use((store) =>
        store.upsertThreads(101, [{ ...detail.thread, user: null }]),
      ),
    );
    await runtime.runPromise(
      ThreadStore.use((store) => store.upsertThreadDetail(101, 5, detail)),
    );

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AppRuntimeProvider runtime={runtime}>{children}</AppRuntimeProvider>
    );

    try {
      // Offline mode blocks all mutations
      const offlineHook = await renderHook(
        ({ thread, offline }: { thread: ThreadDetail; offline: boolean }) =>
          useThreadVotes(thread, offline),
        { initialProps: { thread: detail.thread, offline: true }, wrapper },
      );

      await act(async () => {
        offlineHook.result.current.toggleStar();
        offlineHook.result.current.toggleVote();
        offlineHook.result.current.toggleCommentVote(901, false);
      });
      expect(apiCalls).toEqual([]);
      expect(offlineHook.result.current.isStarred).toBe(false);
      expect(offlineHook.result.current.isVoted).toBe(false);

      // Go online -> toggle star, vote, and comment vote
      await offlineHook.rerender({ thread: detail.thread, offline: false });
      await act(async () => {
        offlineHook.result.current.toggleStar();
        offlineHook.result.current.toggleVote();
        offlineHook.result.current.toggleCommentVote(901, false);
      });

      await waitFor(() => {
        expect(apiCalls.sort()).toEqual([
          "comment:901",
          "star:50",
          "upvote:50",
        ]);
      });

      await waitFor(async () => {
        const cached = await runtime.runPromise(
          ThreadStore.use((store) => store.getCachedThreadDetail(101, 5)),
        );
        expect(cached?.thread.is_starred).toBe(true);
        expect(cached?.thread.star_count).toBe(2);
        expect(cached?.thread.vote).toBe(1);
        expect(cached?.thread.vote_count).toBe(3);
        expect(cached?.thread.comments[0].vote).toBe(1);
        expect(cached?.thread.comments[0].vote_count).toBe(5);
      });

      const row = sqliteDb
        .prepare(
          "SELECT is_starred, star_count, is_voted, vote_count FROM threads WHERE id = 50",
        )
        .get() as {
        is_starred: number;
        star_count: number;
        is_voted: number;
        vote_count: number;
      };
      expect(row).toEqual({
        is_starred: 1,
        star_count: 2,
        is_voted: 1,
        vote_count: 3,
      });

      await offlineHook.unmount();
    } finally {
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("KeyProvider login/logout race aborts in-flight syncCoursePage writes and leaves SQLite clean for the next account", async () => {
    let releaseBatch1!: () => void;
    let batch1Started!: () => void;
    const batch1Gate = new Promise<void>((r) => {
      batch1Started = r;
    });
    const batch1Resume = new Promise<void>((r) => {
      releaseBatch1 = r;
    });

    let insertCalls = 0;
    const { db, sqliteDb } = createNodeDrizzleDb({
      onExecute: async (sqlText) => {
        if (/^\s*insert into "threads"/i.test(sqlText)) {
          insertCalls += 1;
          if (insertCalls === 1) {
            batch1Started();
            await batch1Resume;
          }
        }
      },
    });

    const { layer: sessionLayer } = makeTestSessionLayer({
      apiKey: "initial-account-key",
    });

    let currentAccount = "A";
    const edApiClientLayer = makeMockEdApiClientLayer({
      getThreads: () =>
        Effect.succeed({
          threads:
            currentAccount === "A"
              ? Array.from({ length: 80 }, (_, idx) =>
                  makeApiThread(1000 + idx, idx + 1, {
                    title: `Account A #${idx + 1}`,
                  }),
                )
              : [makeApiThread(9001, 1, { title: "Account B #1" })],
          users: [],
        }),
    });

    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );

    let auth!: ReturnType<typeof useAuthSession>;
    function AuthConsumer() {
      auth = useAuthSession();
      return null;
    }

    try {
      const screen = await render(
        <DbContext.Provider value={db}>
          <AppRuntimeProvider runtime={runtime}>
            <AuthSessionProvider>
              <AuthConsumer />
            </AuthSessionProvider>
          </AppRuntimeProvider>
        </DbContext.Provider>,
      );

      await waitFor(() => {
        expect(auth?.apiKey).toBe("initial-account-key");
      });

      // Start an 80-thread sync for Account A (3 batches); pause mid-batch-1
      const inFlightSync = runtime.runPromise(
        syncCoursePage(101, { offset: 0 }),
      );
      await batch1Gate;

      // User signs out while Account A's batch 1 holds ThreadStore's semaphore
      const logoutPromise = act(async () => {
        await auth.clearApiKey();
      });

      // Release batch 1 -> batches 2 & 3 abort on epoch mismatch, then clearAll wipes batch 1
      releaseBatch1();
      await Promise.all([inFlightSync, logoutPromise]);

      expect(auth.apiKey).toBeNull();
      expect(insertCalls).toBe(1);
      expect(
        (
          sqliteDb.prepare("SELECT COUNT(*) as c FROM threads").get() as {
            c: number;
          }
        ).c,
      ).toBe(0);

      // Account B signs in and syncs cleanly with zero leaked rows from Account A
      currentAccount = "B";
      await act(async () => {
        await auth.setApiKey("account-b-key");
      });
      await runtime.runPromise(syncCoursePage(202, { offset: 0 }));

      const rows = sqliteDb
        .prepare("SELECT id, title FROM threads ORDER BY id ASC")
        .all() as Array<{ id: number; title: string }>;
      expect(rows).toEqual([{ id: 9001, title: "Account B #1" }]);

      await screen.unmount();
    } finally {
      await runtime.dispose();
      sqliteDb.close();
    }
  });
});
