const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");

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

  const fakeEffect = {
    gen: (fn) => ({
      _tag: "gen",
      fn,
      pipe() {
        return this;
      },
    }),
    provide: () => (eff) => eff,
    runPromise: async (eff) => {
      if (eff && eff._tag === "threads") {
        return onFetchThreads
          ? await onFetchThreads(eff.courseId)
          : { threads: [] };
      }
      return onFetchCourses ? await onFetchCourses() : { courses: [] };
    },
  };

  const mod = { exports: {} };
  vm.runInNewContext(code, {
    exports: mod.exports,
    module: mod,
    console,
    require: (id) => {
      if (id === "drizzle-orm") {
        return { inArray: () => null, sql: () => null };
      }
      if (id === "drizzle-orm/expo-sqlite/async") {
        return {
          drizzle: () => ({
            select: () => ({
              from: () => ({
                where: () => ({
                  execute: async () => [],
                }),
              }),
            }),
          }),
        };
      }
      if (id === "effect") {
        return { Effect: fakeEffect };
      }
      if (id === "effect/http") {
        return {
          FetchHttpClient: { layer: {} },
          HttpClient: { HttpClient: {} },
          HttpClientRequest: {
            get: () => ({ pipe: () => ({}) }),
            bearerToken: () => {},
            acceptJson: {},
          },
          HttpClientResponse: {
            schemaBodyJson: () => () => ({}),
          },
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
      if (id === "@/src/db/schema") {
        return { threadsTable: { id: "id" } };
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
      if (id === "@/src/lib/schema") {
        return { UserResponse: {} };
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
      if (id === "@/src/lib/threads") {
        return {
          fetchThreadsFromApi: (courseId) => ({ _tag: "threads", courseId }),
          getThreadWriteSessionEpoch: () => sessionEpoch,
          isThreadAccessError: () => false,
          syncThreadsToDb: async (_db, courseId, threads, options) => {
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

function loadThreadsModule() {
  const filename = path.resolve("src/lib/threads.ts");
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filename,
  }).outputText;

  const mod = { exports: {} };
  vm.runInNewContext(code, {
    exports: mod.exports,
    module: mod,
    console,
    URLSearchParams,
    require: (id) => {
      if (id === "drizzle-orm") {
        return {
          and: () => null,
          eq: () => null,
          inArray: () => null,
          not: () => null,
          sql: () => null,
        };
      }
      if (id === "effect") {
        return {
          Effect: {
            tryPromise: () => ({ pipe: () => ({}) }),
            flatMap: () => (x) => x,
            succeed: (v) => v,
            fail: (e) => e,
            gen: () => ({ pipe: () => ({}) }),
            retry: () => (x) => x,
            provide: () => (x) => x,
            as: () => (x) => x,
            map: () => (x) => x,
            mapError: () => (x) => x,
            catchIf: () => (x) => x,
            tap: () => (x) => x,
            tapError: () => (x) => x,
            log: () => ({}),
            logWarning: () => ({}),
            logError: () => ({}),
            catch: () => (x) => x,
          },
          Schedule: { recurs: () => ({}) },
          Schema: { decodeUnknownEffect: () => () => ({}) },
        };
      }
      if (id === "effect/http") {
        return {
          FetchHttpClient: { layer: {} },
          HttpClient: { HttpClient: {} },
          HttpClientRequest: {
            get: () => ({ pipe: () => ({}) }),
            post: () => ({ pipe: () => ({}) }),
            bearerToken: () => {},
            acceptJson: {},
          },
        };
      }
      if (id === "@/src/db/schema") {
        return {
          threadsTable: {
            id: "id",
            courseId: "course_id",
            isHidden: "is_hidden",
            isPinned: "is_pinned",
            number: "number",
          },
        };
      }
      if (id === "@/src/lib/schema") {
        return {
          ThreadDetailResponse: {},
          ThreadResponse: {},
        };
      }
      if (id === "@/src/lib/storage") {
        return { getApiKey: async () => "key" };
      }
      return require(id);
    },
  });

  return mod.exports;
}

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

test("syncThreadsToDb aborts remaining batches on sign-out and invalidateThreadWriteSession waits for active batch", async () => {
  const threadsMod = loadThreadsModule();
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

  const epoch = threadsMod.getThreadWriteSessionEpoch();
  const syncPromise = threadsMod.syncThreadsToDb(
    fakeDb,
    101,
    makeFakeApiThreads(40),
    { sessionEpoch: epoch },
  );

  // Wait until batch 1 (39 rows) is in flight
  await batch1Started;

  let cleanupResolved = false;
  const invalidatePromise = threadsMod
    .invalidateThreadWriteSession()
    .then(() => {
      cleanupResolved = true;
    });

  // invalidateThreadWriteSession must wait until active batch 1 finishes
  await Promise.resolve();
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
  const nextEpoch = threadsMod.getThreadWriteSessionEpoch();
  const ok = await threadsMod.syncThreadsToDb(
    immediateDb,
    101,
    makeFakeApiThreads(40),
    { sessionEpoch: nextEpoch },
  );
  assert.equal(ok, true);
  assert.deepEqual(freshBatches, [39, 1]);
});

test("invalidateThreadWriteSession does not re-execute a cold Drizzle thenable query builder", async () => {
  const threadsMod = loadThreadsModule();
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

  const epoch = threadsMod.getThreadWriteSessionEpoch();
  const syncPromise = threadsMod.syncThreadsToDb(
    coldDb,
    101,
    makeFakeApiThreads(5),
    { sessionEpoch: epoch },
  );

  await execStarted;
  const invalidatePromise = threadsMod.invalidateThreadWriteSession();
  await Promise.resolve();

  releaseExec();
  await Promise.all([syncPromise, invalidatePromise]);

  // Must have executed strictly once despite both syncThreadsToDb and invalidateThreadWriteSession awaiting it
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
