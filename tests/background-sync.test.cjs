const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const { Effect, Layer } = require("effect");
const ts = require("typescript");
const { registerEffectTestHooks } = require("./helpers/effectTestEnv.cjs");

registerEffectTestHooks();

const { makeTestSessionLayer } = require("../src/lib/effect/session.ts");
const {
  makeThreadStoreLayer,
  ThreadStore,
} = require("../src/lib/effect/threadStore.ts");

function loadBackgroundSyncModule({
  initialApiKey = "account-a-key",
  initialCachedCourses = null,
  onFetchCourses,
  onFetchThreads,
  onSendNotification,
  initialShouldNotify = true,
  initialReserveSlot = true,
} = {}) {
  const filename = path.resolve("src/lib/backgroundSync.ts");
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filename,
  }).outputText;

  let currentApiKey = initialApiKey;
  let cachedCourses = initialCachedCourses;
  let shouldNotify = initialShouldNotify;
  let reserveSlot = initialReserveSlot;
  let sessionEpoch = 0;
  let taskCallback = null;

  const calls = {
    cacheCourses: [],
    syncThreadsToDb: [],
    sendNotification: [],
    syncWidgetConfig: [],
    reserveSlot: 0,
    completeSlot: [],
    releaseSlot: 0,
    openDatabaseSync: 0,
    execSync: [],
  };

  const fakeRuntime = {
    runPromise: async (op) => {
      if (typeof op === "function") return await op();
      return op;
    },
  };

  const fakeEdApi = {
    getUserAndCourses: () => async () =>
      onFetchCourses ? await onFetchCourses() : { courses: [] },
    getThreads: (courseId) => async () =>
      onFetchThreads ? await onFetchThreads(courseId) : { threads: [] },
  };

  const fakeThreadStore = {
    getExistingThreadIds: () => async () => new Set(),
    upsertThreads: (courseId, threads, options) => async () => {
      if (
        options?.sessionEpoch !== undefined &&
        options.sessionEpoch !== sessionEpoch
      ) {
        return false;
      }
      calls.syncThreadsToDb.push({ courseId, threads });
      return true;
    },
  };

  const mod = { exports: {} };
  vm.runInNewContext(code, {
    exports: mod.exports,
    module: mod,
    console,
    require: (id) => {
      if (id === "drizzle-orm/expo-sqlite/async") {
        return {
          drizzle: () => ({}),
        };
      }
      if (id === "expo-background-task") {
        return {
          BackgroundTaskResult: { Success: 1, Failed: 2 },
          registerTaskAsync: async () => {},
          unregisterTaskAsync: async () => {},
        };
      }
      if (id === "expo-sqlite") {
        return {
          openDatabaseSync: () => {
            calls.openDatabaseSync += 1;
            return {
              execSync: (sql) => {
                calls.execSync.push(sql);
              },
            };
          },
        };
      }
      if (id === "expo-task-manager") {
        return {
          defineTask: (_name, cb) => {
            taskCallback = cb;
          },
          isTaskRegisteredAsync: async () => false,
        };
      }
      if (id === "@/src/lib/effect/edApiClient") {
        return {
          EdApiClient: { use: (fn) => fn(fakeEdApi) },
        };
      }
      if (id === "@/src/lib/effect/errors") {
        return {
          isAccessError: () => false,
        };
      }
      if (id === "@/src/lib/effect/runtime") {
        return {
          createLiveAppRuntime: () => fakeRuntime,
        };
      }
      if (id === "@/src/lib/effect/session") {
        return {
          getLiveSessionEpoch: () => sessionEpoch,
        };
      }
      if (id === "@/src/lib/effect/threadStore") {
        return {
          ThreadStore: { use: (fn) => fn(fakeThreadStore) },
        };
      }
      if (id === "@/src/lib/notifications") {
        return {
          isInSleepHours: () => false,
          requestNotificationPermissions: async () => true,
          sendNewThreadNotification: async (...args) => {
            calls.sendNotification.push(args);
            if (onSendNotification) {
              await onSendNotification(...args);
            }
          },
          shouldSendNotification: () => shouldNotify,
        };
      }
      if (id === "@/src/lib/storage") {
        return {
          initStorage: async () => {},
          getApiKey: async () => currentApiKey,
          getCachedCourses: () => cachedCourses,
          cacheCourses: (courses) => {
            calls.cacheCourses.push(courses);
            cachedCourses = courses;
          },
        };
      }
      if (id === "@/src/lib/widgets") {
        return {
          syncWidgetConfig: (...args) => {
            calls.syncWidgetConfig.push(args);
          },
          tryReserveAndroidNotificationSlot: () => {
            calls.reserveSlot += 1;
            return reserveSlot ? 42 : null;
          },
          completeAndroidNotificationSlot: (token, tsVal) => {
            calls.completeSlot.push([token, tsVal]);
            return true;
          },
          releaseAndroidNotificationSlot: (token) => {
            calls.releaseSlot += 1;
            calls.releasedTokens = calls.releasedTokens || [];
            calls.releasedTokens.push(token);
            return true;
          },
        };
      }
      return require(id);
    },
  });

  return {
    runTask: () => taskCallback(),
    calls,
    setApiKey: (next) => {
      currentApiKey = next;
    },
    setShouldNotify: (next) => {
      shouldNotify = next;
    },
    setReserveSlot: (next) => {
      reserveSlot = next;
    },
    bumpSessionEpoch: () => {
      sessionEpoch += 1;
    },
    getCachedCourses: () => cachedCourses,
  };
}

test("backgroundSync discards fetched courses if user signs out while request is in flight", async () => {
  const courseA = {
    id: 101,
    code: "CS101",
    name: "Intro CS",
    status: "active",
  };
  let env;
  env = loadBackgroundSyncModule({
    initialApiKey: "account-a-key",
    initialCachedCourses: null,
    onFetchCourses: async () => {
      // Simulate sign-out clearing API key while /api/user is in flight
      env.setApiKey(null);
      return { courses: [{ course: courseA }] };
    },
  });

  const result = await env.runTask();
  assert.equal(result, 2); // BackgroundTaskResult.Failed
  assert.equal(env.calls.cacheCourses.length, 0);
  assert.equal(env.getCachedCourses(), null);
  assert.equal(env.calls.syncWidgetConfig.length, 0);
});

test("backgroundSync discards fetched courses if account changes while request is in flight", async () => {
  const courseA = {
    id: 101,
    code: "CS101",
    name: "Intro CS",
    status: "active",
  };
  let env;
  env = loadBackgroundSyncModule({
    initialApiKey: "account-a-key",
    initialCachedCourses: null,
    onFetchCourses: async () => {
      env.setApiKey("account-b-key");
      return { courses: [{ course: courseA }] };
    },
  });

  const result = await env.runTask();
  assert.equal(result, 2); // BackgroundTaskResult.Failed
  assert.equal(env.calls.cacheCourses.length, 0);
  assert.equal(env.calls.syncWidgetConfig.length, 0);
});

test("backgroundSync aborts before writing threads or notifying if user signs out mid-loop", async () => {
  const courseA = {
    id: 101,
    code: "CS101",
    name: "Intro CS",
    status: "active",
  };
  let env;
  env = loadBackgroundSyncModule({
    initialApiKey: "account-a-key",
    initialCachedCourses: [courseA],
    onFetchCourses: async () => ({ courses: [{ course: courseA }] }),
    onFetchThreads: async () => {
      env.setApiKey(null);
      return { threads: [{ id: 500, title: "Private thread" }] };
    },
  });

  const result = await env.runTask();
  assert.equal(result, 2); // BackgroundTaskResult.Failed
  assert.equal(env.calls.cacheCourses.length, 1);
  assert.equal(env.calls.syncThreadsToDb.length, 0);
  assert.equal(env.calls.sendNotification.length, 0);
  assert.equal(env.calls.syncWidgetConfig.length, 0);
});

test("backgroundSync caches courses and syncs threads normally when API key is unchanged", async () => {
  const courseA = {
    id: 101,
    code: "CS101",
    name: "Intro CS",
    status: "active",
  };
  const env = loadBackgroundSyncModule({
    initialApiKey: "account-a-key",
    initialCachedCourses: null,
    onFetchCourses: async () => ({ courses: [{ course: courseA }] }),
    onFetchThreads: async () => ({
      threads: [{ id: 500, title: "New thread" }],
    }),
  });

  const result = await env.runTask();
  assert.equal(result, 1); // BackgroundTaskResult.Success
  assert.equal(env.calls.cacheCourses.length, 1);
  assert.equal(env.calls.syncThreadsToDb.length, 1);
  assert.equal(env.calls.sendNotification.length, 1);
  assert.equal(env.calls.completeSlot.length, 1);
  assert.equal(env.calls.syncWidgetConfig.length, 1);
});

test("backgroundSync rechecks notification policy before posting so concurrent native post suppresses JS post", async () => {
  const courseA = {
    id: 101,
    code: "CS101",
    name: "Intro CS",
    status: "active",
  };
  let env;
  env = loadBackgroundSyncModule({
    initialApiKey: "account-a-key",
    initialCachedCourses: [courseA],
    initialShouldNotify: true,
    onFetchCourses: async () => ({ courses: [{ course: courseA }] }),
    onFetchThreads: async () => {
      // Simulate native widget sync posting while JS task was fetching
      env.setShouldNotify(false);
      return { threads: [{ id: 500, title: "New thread" }] };
    },
  });

  const result = await env.runTask();
  assert.equal(result, 1);
  assert.equal(env.calls.sendNotification.length, 0);
  assert.equal(env.calls.reserveSlot, 0);
});

test("backgroundSync skips notification when shared native reservation is denied and releases slot on error", async () => {
  const courseA = {
    id: 101,
    code: "CS101",
    name: "Intro CS",
    status: "active",
  };

  const deniedEnv = loadBackgroundSyncModule({
    initialApiKey: "account-a-key",
    initialCachedCourses: [courseA],
    initialReserveSlot: false,
    onFetchCourses: async () => ({ courses: [{ course: courseA }] }),
    onFetchThreads: async () => ({
      threads: [{ id: 500, title: "New thread" }],
    }),
  });
  await deniedEnv.runTask();
  assert.equal(deniedEnv.calls.reserveSlot, 1);
  assert.equal(deniedEnv.calls.sendNotification.length, 0);

  const failingEnv = loadBackgroundSyncModule({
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
  assert.equal(failingEnv.calls.releaseSlot, 1);
  assert.equal(failingEnv.calls.completeSlot.length, 0);
});

function makeFakeApiThreads(count) {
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
  }));
}

test("ThreadStore upsertThreads aborts remaining batches on sign-out and drainWrites waits for active batch", async () => {
  const insertedBatches = [];
  let resolveBatch1;
  const batch1Started = new Promise((resolve) => {
    resolveBatch1 = resolve;
  });
  let finishBatch1;
  const batch1Gate = new Promise((resolve) => {
    finishBatch1 = resolve;
  });

  const fakeDb = {
    insert: () => ({
      values: (batch) => ({
        onConflictDoUpdate: async () => {
          insertedBatches.push(batch.length);
          if (insertedBatches.length === 1) {
            resolveBatch1();
            await batch1Gate;
          }
        },
      }),
    }),
  };

  const { service: session, layer: sessionLayer } = makeTestSessionLayer({
    apiKey: "key-1",
  });
  const storeLayer = makeThreadStoreLayer(fakeDb).pipe(
    Layer.provide(sessionLayer),
  );
  const store = await Effect.runPromise(
    ThreadStore.asEffect
      ? ThreadStore
      : Effect.provide(ThreadStore, storeLayer),
  );

  const epoch = session.getSessionEpochSync();
  const syncPromise = Effect.runPromise(
    store.upsertThreads(101, makeFakeApiThreads(40), { sessionEpoch: epoch }),
  );

  // Wait until batch 1 (39 rows) is in flight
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

  // drainWrites must wait until active batch 1 finishes
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(cleanupResolved, false);

  finishBatch1();
  const [wrote] = await Promise.all([syncPromise, invalidatePromise]);

  assert.equal(cleanupResolved, true);
  assert.equal(wrote, false);
  // Batch 2 (row 40) must never be inserted after sign-out invalidation
  assert.deepEqual(insertedBatches, [39]);

  // An unchanged session still commits all batches (39 + 1)
  const freshBatches = [];
  const immediateDb = {
    insert: () => ({
      values: (batch) => ({
        onConflictDoUpdate: async () => {
          freshBatches.push(batch.length);
        },
      }),
    }),
  };
  const immediateStore = await Effect.runPromise(
    Effect.provide(
      ThreadStore,
      makeThreadStoreLayer(immediateDb).pipe(Layer.provide(sessionLayer)),
    ),
  );
  const nextEpoch = session.getSessionEpochSync();
  const ok = await Effect.runPromise(
    immediateStore.upsertThreads(101, makeFakeApiThreads(40), {
      sessionEpoch: nextEpoch,
    }),
  );
  assert.equal(ok, true);
  assert.deepEqual(freshBatches, [39, 1]);
});

test("ThreadStore drainWrites does not re-execute a cold Drizzle thenable query builder", async () => {
  let executeCount = 0;
  let releaseExec;
  let execStartedResolve;
  const execStarted = new Promise((resolve) => {
    execStartedResolve = resolve;
  });

  // Cold thenable mimicking Drizzle's query builder where each `.then()` calls execute()
  const coldBuilder = {
    // biome-ignore lint/suspicious/noThenProperty: intentional cold thenable test double for Drizzle query builder
    then(onFulfilled, onRejected) {
      executeCount += 1;
      execStartedResolve();
      return new Promise((resolve) => {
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
  };

  const { service: session, layer: sessionLayer } = makeTestSessionLayer({
    apiKey: "key-1",
  });
  const store = await Effect.runPromise(
    Effect.provide(
      ThreadStore,
      makeThreadStoreLayer(coldDb).pipe(Layer.provide(sessionLayer)),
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

  // Must have executed strictly once despite concurrent drainWrites
  assert.equal(executeCount, 1);
});

test("backgroundSync enables WAL + busy_timeout and reuses a single DB handle across runs", async () => {
  const { runTask, calls } = loadBackgroundSyncModule({
    initialCachedCourses: [],
    onFetchCourses: async () => ({ courses: [] }),
  });

  await runTask();
  await runTask();

  assert.equal(calls.openDatabaseSync, 1);
  assert.equal(calls.execSync.length, 1);
  assert.match(calls.execSync[0], /PRAGMA journal_mode = WAL/i);
  assert.match(calls.execSync[0], /PRAGMA busy_timeout = 5000/i);
});
