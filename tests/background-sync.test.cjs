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
  let taskCallback = null;

  const calls = {
    cacheCourses: [],
    syncThreadsToDb: [],
    sendNotification: [],
    syncWidgetConfig: [],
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
        return { openDatabaseSync: () => ({}) };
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
          },
          shouldSendNotification: () => true,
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
          isThreadAccessError: () => false,
          syncThreadsToDb: async (_db, courseId, threads) => {
            calls.syncThreadsToDb.push({ courseId, threads });
          },
        };
      }
      if (id === "@/src/lib/widgets") {
        return {
          syncWidgetConfig: (...args) => {
            calls.syncWidgetConfig.push(args);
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
  assert.equal(env.calls.syncWidgetConfig.length, 1);
});
