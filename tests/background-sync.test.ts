import { Effect, Layer, type Schema } from "effect";
import { makeTestSessionLayer } from "@/src/lib/effect/session";
import {
  makeThreadStoreLayer,
  ThreadStore,
} from "@/src/lib/effect/threadStore";
import type { ThreadUser } from "@/src/lib/schema";
import type { Db } from "@/src/providers/dbProvider";

type ApiThreadUser = Schema.Schema.Type<typeof ThreadUser>;

interface BackgroundSyncEnvOptions {
  initialApiKey?: string | null;
  initialCachedCourses?: Array<Record<string, unknown>> | null;
  onFetchCourses?: () => Promise<{ courses: Array<{ course: unknown }> }>;
  onFetchThreads?: (
    courseId: number,
  ) => Promise<{ threads: Array<Record<string, unknown>> }>;
  onSendNotification?: (...args: unknown[]) => Promise<void>;
  onCaptureReadStateVersion?: () => Promise<number>;
  initialShouldNotify?: boolean;
  initialReserveSlot?: boolean;
}

function loadBackgroundSyncEnv(options: BackgroundSyncEnvOptions = {}) {
  let currentApiKey: string | null =
    options.initialApiKey !== undefined
      ? options.initialApiKey
      : "account-a-key";
  let cachedCourses = options.initialCachedCourses ?? null;
  let shouldNotify = options.initialShouldNotify ?? true;
  let reserveSlot = options.initialReserveSlot ?? true;
  let sessionEpoch = 0;
  let taskCallback: (() => Promise<number>) | null = null;

  const calls = {
    cacheCourses: [] as unknown[],
    syncThreadsToDb: [] as Array<{ courseId: number; threads: unknown[] }>,
    sendNotification: [] as unknown[][],
    syncWidgetConfig: [] as unknown[][],
    reserveSlot: 0,
    completeSlot: [] as Array<[number, number]>,
    releaseSlot: 0,
    releasedTokens: [] as number[],
    openDatabaseSync: 0,
    execSync: [] as string[],
  };

  const fakeRuntime = {
    runPromise: async (op: unknown) => {
      if (typeof op === "function") return await (op as () => unknown)();
      return op;
    },
  };

  const fakeEdApi = {
    getUserAndCourses: () => async () =>
      options.onFetchCourses ? await options.onFetchCourses() : { courses: [] },
    getThreads: (courseId: number) => async () =>
      options.onFetchThreads
        ? await options.onFetchThreads(courseId)
        : { threads: [] },
  };

  const fakeThreadStore = {
    getExistingThreadIds: () => async () => new Set<number>(),
    captureReadStateVersion: () => async () =>
      options.onCaptureReadStateVersion
        ? await options.onCaptureReadStateVersion()
        : 1,
    upsertThreads:
      (
        courseId: number,
        threads: unknown[],
        upsertOptions?: { sessionEpoch?: number },
      ) =>
      async () => {
        if (
          upsertOptions?.sessionEpoch !== undefined &&
          upsertOptions.sessionEpoch !== sessionEpoch
        ) {
          return false;
        }
        calls.syncThreadsToDb.push({ courseId, threads });
        return true;
      },
  };

  jest.isolateModules(() => {
    jest.doMock("drizzle-orm/expo-sqlite/async", () => ({
      drizzle: () => ({}),
    }));
    jest.doMock("expo-background-task", () => ({
      BackgroundTaskResult: { Success: 1, Failed: 2 },
      registerTaskAsync: async () => {},
      unregisterTaskAsync: async () => {},
    }));
    jest.doMock("expo-sqlite", () => ({
      openDatabaseSync: () => {
        calls.openDatabaseSync += 1;
        return {
          execSync: (sqlText: string) => {
            calls.execSync.push(sqlText);
          },
        };
      },
    }));
    jest.doMock("expo-task-manager", () => ({
      defineTask: (_name: string, cb: () => Promise<number>) => {
        taskCallback = cb;
      },
      isTaskRegisteredAsync: async () => false,
    }));
    jest.doMock("@/src/lib/effect/edApiClient", () => ({
      EdApiClient: {
        use: (fn: (api: typeof fakeEdApi) => unknown) => fn(fakeEdApi),
      },
    }));
    jest.doMock("@/src/lib/effect/errors", () => ({
      isAccessError: () => false,
    }));
    jest.doMock("@/src/lib/effect/runtime", () => ({
      createLiveAppRuntime: () => fakeRuntime,
    }));
    jest.doMock("@/src/lib/effect/session", () => ({
      getLiveSessionEpoch: () => sessionEpoch,
    }));
    jest.doMock("@/src/lib/effect/threadStore", () => ({
      ThreadStore: {
        use: (fn: (store: typeof fakeThreadStore) => unknown) =>
          fn(fakeThreadStore),
      },
    }));
    jest.doMock("@/src/lib/notifications", () => ({
      isInSleepHours: () => false,
      requestNotificationPermissions: async () => true,
      sendNewThreadNotification: async (...args: unknown[]) => {
        calls.sendNotification.push(args);
        if (options.onSendNotification) {
          await options.onSendNotification(...args);
        }
      },
      shouldSendNotification: () => shouldNotify,
    }));
    jest.doMock("@/src/lib/storage", () => ({
      initStorage: async () => {},
      getApiKey: async () => currentApiKey,
      getCachedCourses: () => cachedCourses,
      cacheCourses: (courses: Array<Record<string, unknown>>) => {
        calls.cacheCourses.push(courses);
        cachedCourses = courses;
      },
    }));
    jest.doMock("@/src/lib/widgets", () => ({
      syncWidgetConfig: (...args: unknown[]) => {
        calls.syncWidgetConfig.push(args);
      },
      tryReserveAndroidNotificationSlot: () => {
        calls.reserveSlot += 1;
        return reserveSlot ? 42 : null;
      },
      completeAndroidNotificationSlot: (token: number, tsVal: number) => {
        calls.completeSlot.push([token, tsVal]);
        return true;
      },
      releaseAndroidNotificationSlot: (token: number) => {
        calls.releaseSlot += 1;
        calls.releasedTokens.push(token);
        return true;
      },
    }));

    require("@/src/lib/backgroundSync");
  });

  return {
    runTask: () => {
      if (!taskCallback) {
        throw new Error("backgroundSync did not register task callback");
      }
      return taskCallback();
    },
    calls,
    setApiKey: (next: string | null) => {
      currentApiKey = next;
    },
    setShouldNotify: (next: boolean) => {
      shouldNotify = next;
    },
    setReserveSlot: (next: boolean) => {
      reserveSlot = next;
    },
    bumpSessionEpoch: () => {
      sessionEpoch += 1;
    },
    getCachedCourses: () => cachedCourses,
  };
}

function makeFakeApiThreads(count: number): ApiThreadUser[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: idx + 1,
    title: `Thread ${idx + 1}`,
    number: idx + 1,
    user_id: 1,
    type: "question",
    content: "<document/>",
    document: "",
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
    user: null,
    created_at: "2026-05-10T11:00:00Z",
    updated_at: null,
    is_starred: false,
    vote: 0,
    is_seen: false,
  }));
}

describe("backgroundSync", () => {
  test("discards fetched courses if user signs out while request is in flight", async () => {
    const courseA = {
      id: 101,
      code: "CS101",
      name: "Intro CS",
      status: "active",
    };
    let env!: ReturnType<typeof loadBackgroundSyncEnv>;
    env = loadBackgroundSyncEnv({
      initialApiKey: "account-a-key",
      initialCachedCourses: null,
      onFetchCourses: async () => {
        env.setApiKey(null);
        return { courses: [{ course: courseA }] };
      },
    });

    const result = await env.runTask();
    expect(result).toBe(2); // BackgroundTaskResult.Failed
    expect(env.calls.cacheCourses).toHaveLength(0);
    expect(env.getCachedCourses()).toBeNull();
    expect(env.calls.syncWidgetConfig).toHaveLength(0);
  });

  test("discards fetched courses if account changes while request is in flight", async () => {
    const courseA = {
      id: 101,
      code: "CS101",
      name: "Intro CS",
      status: "active",
    };
    let env!: ReturnType<typeof loadBackgroundSyncEnv>;
    env = loadBackgroundSyncEnv({
      initialApiKey: "account-a-key",
      initialCachedCourses: null,
      onFetchCourses: async () => {
        env.setApiKey("account-b-key");
        return { courses: [{ course: courseA }] };
      },
    });

    const result = await env.runTask();
    expect(result).toBe(2);
    expect(env.calls.cacheCourses).toHaveLength(0);
    expect(env.calls.syncWidgetConfig).toHaveLength(0);
  });

  test("aborts before writing threads or notifying if user signs out mid-loop", async () => {
    const courseA = {
      id: 101,
      code: "CS101",
      name: "Intro CS",
      status: "active",
    };
    let env!: ReturnType<typeof loadBackgroundSyncEnv>;
    env = loadBackgroundSyncEnv({
      initialApiKey: "account-a-key",
      initialCachedCourses: [courseA],
      onFetchCourses: async () => ({ courses: [{ course: courseA }] }),
      onFetchThreads: async () => {
        env.setApiKey(null);
        return { threads: [{ id: 500, title: "Private thread" }] };
      },
    });

    const result = await env.runTask();
    expect(result).toBe(2);
    expect(env.calls.cacheCourses).toHaveLength(1);
    expect(env.calls.syncThreadsToDb).toHaveLength(0);
    expect(env.calls.sendNotification).toHaveLength(0);
    expect(env.calls.syncWidgetConfig).toHaveLength(0);
  });

  test("caches courses and syncs threads normally when API key is unchanged", async () => {
    const courseA = {
      id: 101,
      code: "CS101",
      name: "Intro CS",
      status: "active",
    };
    const env = loadBackgroundSyncEnv({
      initialApiKey: "account-a-key",
      initialCachedCourses: null,
      onFetchCourses: async () => ({ courses: [{ course: courseA }] }),
      onFetchThreads: async () => ({
        threads: [{ id: 500, title: "New thread" }],
      }),
    });

    const result = await env.runTask();
    expect(result).toBe(1); // BackgroundTaskResult.Success
    expect(env.calls.cacheCourses).toHaveLength(1);
    expect(env.calls.syncThreadsToDb).toHaveLength(1);
    expect(env.calls.sendNotification).toHaveLength(1);
    expect(env.calls.completeSlot).toHaveLength(1);
    expect(env.calls.syncWidgetConfig).toHaveLength(1);
  });

  test("rechecks notification policy before posting so concurrent native post suppresses JS post", async () => {
    const courseA = {
      id: 101,
      code: "CS101",
      name: "Intro CS",
      status: "active",
    };
    let env!: ReturnType<typeof loadBackgroundSyncEnv>;
    env = loadBackgroundSyncEnv({
      initialApiKey: "account-a-key",
      initialCachedCourses: [courseA],
      initialShouldNotify: true,
      onFetchCourses: async () => ({ courses: [{ course: courseA }] }),
      onFetchThreads: async () => {
        env.setShouldNotify(false);
        return { threads: [{ id: 500, title: "New thread" }] };
      },
    });

    const result = await env.runTask();
    expect(result).toBe(1);
    expect(env.calls.sendNotification).toHaveLength(0);
    expect(env.calls.reserveSlot).toBe(0);
  });

  test("skips notification when shared native reservation is denied and releases slot on error", async () => {
    const courseA = {
      id: 101,
      code: "CS101",
      name: "Intro CS",
      status: "active",
    };

    const deniedEnv = loadBackgroundSyncEnv({
      initialApiKey: "account-a-key",
      initialCachedCourses: [courseA],
      initialReserveSlot: false,
      onFetchCourses: async () => ({ courses: [{ course: courseA }] }),
      onFetchThreads: async () => ({
        threads: [{ id: 500, title: "New thread" }],
      }),
    });
    await deniedEnv.runTask();
    expect(deniedEnv.calls.reserveSlot).toBe(1);
    expect(deniedEnv.calls.sendNotification).toHaveLength(0);

    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const failingEnv = loadBackgroundSyncEnv({
        initialApiKey: "account-a-key",
        initialCachedCourses: [courseA],
        initialReserveSlot: true,
        onFetchCourses: async () => ({ courses: [{ course: courseA }] }),
        onFetchThreads: async () => ({
          threads: [{ id: 500, title: "New thread" }],
        }),
        onSendNotification: async () => {
          throw new Error("notification failed");
        },
      });
      await failingEnv.runTask();
      expect(failingEnv.calls.releaseSlot).toBe(1);
      expect(failingEnv.calls.completeSlot).toHaveLength(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  test("ThreadStore upsertThreads aborts remaining batches on sign-out and drainWrites waits for active batch", async () => {
    const insertedBatches: number[] = [];
    let resolveBatch1!: () => void;
    const batch1Started = new Promise<void>((resolve) => {
      resolveBatch1 = resolve;
    });
    let finishBatch1!: () => void;
    const batch1Gate = new Promise<void>((resolve) => {
      finishBatch1 = resolve;
    });

    const fakeDb = {
      insert: () => ({
        values: (batch: unknown[]) => ({
          onConflictDoUpdate: async () => {
            insertedBatches.push(batch.length);
            if (insertedBatches.length === 1) {
              resolveBatch1();
              await batch1Gate;
            }
          },
        }),
      }),
    } as unknown as Db;

    const { service: session, layer: sessionLayer } = makeTestSessionLayer({
      apiKey: "key-1",
    });
    const storeLayer = makeThreadStoreLayer(fakeDb).pipe(
      Layer.provide(sessionLayer),
    );
    const store = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* ThreadStore;
      }).pipe(Effect.provide(storeLayer)),
    );

    const epoch = session.getSessionEpochSync();
    const syncPromise = Effect.runPromise(
      store.upsertThreads(101, makeFakeApiThreads(40), { sessionEpoch: epoch }),
    );

    await batch1Started;

    let cleanupResolved = false;
    const invalidatePromise = Effect.runPromise(
      Effect.gen(function* () {
        yield* session.invalidateSession();
        yield* store.drainWrites();
      }),
    ).then(() => {
      cleanupResolved = true;
    });

    await new Promise((r) => setTimeout(r, 10));
    expect(cleanupResolved).toBe(false);

    finishBatch1();
    const [wrote] = await Promise.all([syncPromise, invalidatePromise]);

    expect(cleanupResolved).toBe(true);
    expect(wrote).toBe(false);
    expect(insertedBatches).toEqual([39]);

    const freshBatches: number[] = [];
    const immediateDb = {
      insert: () => ({
        values: (batch: unknown[]) => ({
          onConflictDoUpdate: async () => {
            freshBatches.push(batch.length);
          },
        }),
      }),
    } as unknown as Db;
    const immediateStore = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* ThreadStore;
      }).pipe(
        Effect.provide(
          makeThreadStoreLayer(immediateDb).pipe(Layer.provide(sessionLayer)),
        ),
      ),
    );
    const nextEpoch = session.getSessionEpochSync();
    const ok = await Effect.runPromise(
      immediateStore.upsertThreads(101, makeFakeApiThreads(40), {
        sessionEpoch: nextEpoch,
      }),
    );
    expect(ok).toBe(true);
    expect(freshBatches).toEqual([39, 1]);
  });

  test("ThreadStore drainWrites does not re-execute a cold Drizzle thenable query builder", async () => {
    let executeCount = 0;
    let releaseExec!: () => void;
    let execStartedResolve!: () => void;
    const execStarted = new Promise<void>((resolve) => {
      execStartedResolve = resolve;
    });

    const coldBuilder = {
      // biome-ignore lint/suspicious/noThenProperty: intentional cold thenable test double for Drizzle query builder
      then(
        onFulfilled?: (v: unknown) => unknown,
        onRejected?: (e: unknown) => unknown,
      ) {
        executeCount += 1;
        execStartedResolve();
        return new Promise<void>((resolve) => {
          releaseExec = resolve;
        }).then(onFulfilled, onRejected);
      },
    };

    const coldDb = {
      insert: () => ({
        values: () => ({
          onConflictDoUpdate: () => coldBuilder,
        }),
      }),
    } as unknown as Db;

    const { service: session, layer: sessionLayer } = makeTestSessionLayer({
      apiKey: "key-1",
    });
    const store = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* ThreadStore;
      }).pipe(
        Effect.provide(
          makeThreadStoreLayer(coldDb).pipe(Layer.provide(sessionLayer)),
        ),
      ),
    );

    const epoch = session.getSessionEpochSync();
    const syncPromise = Effect.runPromise(
      store.upsertThreads(101, makeFakeApiThreads(5), { sessionEpoch: epoch }),
    );

    await execStarted;
    const invalidatePromise = Effect.runPromise(
      Effect.gen(function* () {
        yield* session.invalidateSession();
        yield* store.drainWrites();
      }),
    );
    await Promise.resolve();

    releaseExec();
    await Promise.all([syncPromise, invalidatePromise]);

    expect(executeCount).toBe(1);
  });

  test("enables WAL + busy_timeout and reuses a single DB handle across runs", async () => {
    const { runTask, calls } = loadBackgroundSyncEnv({
      initialCachedCourses: [],
      onFetchCourses: async () => ({ courses: [] }),
    });

    await runTask();
    await runTask();

    expect(calls.openDatabaseSync).toBe(1);
    expect(calls.execSync).toHaveLength(1);
    expect(calls.execSync[0]).toMatch(/PRAGMA journal_mode = WAL/i);
    expect(calls.execSync[0]).toMatch(/PRAGMA busy_timeout = 5000/i);
  });

  test("returns Failed when a non-access error prevents every course from syncing", async () => {
    const courseA = {
      id: 101,
      code: "CS101",
      name: "Intro CS",
      status: "active",
    };
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const env = loadBackgroundSyncEnv({
        initialApiKey: "account-a-key",
        initialCachedCourses: [courseA],
        onFetchCourses: async () => ({ courses: [{ course: courseA }] }),
        onCaptureReadStateVersion: async () => {
          throw new Error("no such table: read_state_clock");
        },
      });

      const result = await env.runTask();
      expect(result).toBe(2); // BackgroundTaskResult.Failed
      expect(env.calls.syncThreadsToDb).toHaveLength(0);
      expect(env.calls.syncWidgetConfig).toHaveLength(0);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
