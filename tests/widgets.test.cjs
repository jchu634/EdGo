const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");

function loadWidgetsModule({
  platformOs = "android",
  nativeAvailable = true,
} = {}) {
  const filename = path.resolve("src/lib/widgets.ts");
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filename,
  }).outputText;

  const calls = {
    syncConfig: [],
    refreshWidgets: 0,
    clearSession: 0,
    triggerSync: [],
    reserveSlot: [],
    completeSlot: [],
    releaseSlot: 0,
  };

  let clearSessionResult = true;
  let reserveSlotResult = 7;

  let nativeLastNotified = 0;
  let jsLastNotified = 0;
  let cachedCourses = [
    { id: 101, code: "CS101", name: "Intro to CS", status: "active" },
    { id: 202, code: "MATH201", name: "Linear Algebra", status: "archived" },
  ];
  const notifSettings = {
    enabled: true,
    frequency: "every_4_hours",
    sleepHoursEnabled: true,
    sleepHoursStart: 23,
    sleepHoursEnd: 6,
  };
  const themePreference = "dark";

  const mod = { exports: {} };
  vm.runInNewContext(code, {
    exports: mod.exports,
    module: mod,
    console,
    require: (id) => {
      if (id === "react-native") {
        return { Platform: { OS: platformOs } };
      }
      if (id === "@/modules/edgo-widgets") {
        return {
          isEdGoWidgetsAvailable: () => nativeAvailable,
          syncWidgetConfigNative: (payload) => {
            calls.syncConfig.push(payload);
            if (payload.lastNotifiedTimestamp) {
              nativeLastNotified = Math.max(
                nativeLastNotified,
                payload.lastNotifiedTimestamp,
              );
            }
          },
          refreshWidgetsNative: () => {
            calls.refreshWidgets += 1;
          },
          clearWidgetSessionNative: () => {
            calls.clearSession += 1;
            return clearSessionResult;
          },
          tryReserveNotificationSlotNative: (nowMs, jsTs) => {
            calls.reserveSlot.push([nowMs, jsTs]);
            return reserveSlotResult;
          },
          completeNotificationSlotNative: (token, tsVal) => {
            calls.completeSlot.push([token, tsVal]);
            return true;
          },
          releaseNotificationSlotNative: (token) => {
            calls.releaseSlot += 1;
            calls.releasedTokens = calls.releasedTokens || [];
            calls.releasedTokens.push(token);
            return true;
          },
          getWidgetLastNotifiedTimestampNative: () => nativeLastNotified,
          getWidgetStatusNative: () => ({
            activeWidgetCount: 2,
            lastSyncAt: 1700000000000,
            lastSyncStatus: "ok",
            lastSyncNewThreads: 3,
            lastNotifiedTimestamp: nativeLastNotified,
          }),
          triggerWidgetBackgroundSyncNative: async (force) => {
            calls.triggerSync.push(force);
            nativeLastNotified = 1700005000000;
            return {
              executed: true,
              status: "ok",
              syncedCourses: 1,
              upsertedThreads: 12,
              newThreadsCount: 1,
              notified: true,
            };
          },
        };
      }
      if (id === "@/src/lib/storage") {
        return {
          getCachedCourses: () => cachedCourses,
          getNotificationSettings: () => notifSettings,
          getThemePreference: () => themePreference,
          getLastNotifiedTimestamp: () => jsLastNotified,
          setLastNotifiedTimestamp: (tsVal) => {
            jsLastNotified = tsVal;
          },
        };
      }
      return require(id);
    },
  });

  return {
    widgets: mod.exports,
    calls,
    setNativeLastNotified: (v) => {
      nativeLastNotified = v;
    },
    setJsLastNotified: (v) => {
      jsLastNotified = v;
    },
    getJsLastNotified: () => jsLastNotified,
    getNativeLastNotified: () => nativeLastNotified,
    setCachedCourses: (c) => {
      cachedCourses = c;
    },
    setClearSessionResult: (v) => {
      clearSessionResult = v;
    },
    setReserveSlotResult: (v) => {
      reserveSlotResult = v;
    },
  };
}

test("syncWidgetConfig serializes courses, notifications, theme, and refreshes when requested", () => {
  const { widgets, calls, setJsLastNotified } = loadWidgetsModule();
  setJsLastNotified(1700001000000);

  widgets.syncWidgetConfig(undefined, { refresh: true });

  assert.equal(calls.syncConfig.length, 1);
  assert.deepEqual(structuredClone(calls.syncConfig[0]), {
    courses: [
      { id: 101, code: "CS101", name: "Intro to CS", status: "active" },
      { id: 202, code: "MATH201", name: "Linear Algebra", status: "archived" },
    ],
    notifications: {
      enabled: true,
      frequency: "every_4_hours",
      sleepHoursEnabled: true,
      sleepHoursStart: 23,
      sleepHoursEnd: 6,
    },
    themePreference: "dark",
    lastNotifiedTimestamp: 1700001000000,
  });
  assert.equal(calls.refreshWidgets, 1);
});

test("reconcileLastNotifiedTimestamp merges JS and native timestamps bidirectionally", () => {
  const {
    widgets,
    setJsLastNotified,
    setNativeLastNotified,
    getJsLastNotified,
    getNativeLastNotified,
  } = loadWidgetsModule();

  // Native widget notified more recently than JS
  setJsLastNotified(1000);
  setNativeLastNotified(5000);
  assert.equal(widgets.reconcileLastNotifiedTimestamp(), 5000);
  assert.equal(getJsLastNotified(), 5000);

  // JS notified more recently than native widget
  setJsLastNotified(9000);
  assert.equal(widgets.reconcileLastNotifiedTimestamp(), 9000);
  assert.equal(getNativeLastNotified(), 9000);
});

test("triggerAndroidWidgetSync syncs config, runs native sync, and reconciles timestamps", async () => {
  const { widgets, calls, getJsLastNotified } = loadWidgetsModule();
  const outcome = await widgets.triggerAndroidWidgetSync(true);

  assert.equal(outcome.executed, true);
  assert.equal(outcome.notified, true);
  assert.deepEqual(calls.triggerSync, [true]);
  assert.equal(getJsLastNotified(), 1700005000000);
});

test("no-ops cleanly on non-Android platforms", async () => {
  const { widgets, calls, setJsLastNotified } = loadWidgetsModule({
    platformOs: "ios",
    nativeAvailable: false,
  });
  setJsLastNotified(12345);

  assert.equal(widgets.isAndroidWidgetsSupported(), false);
  widgets.syncWidgetConfig(undefined, { refresh: true });
  widgets.refreshAndroidWidgets();
  widgets.clearAndroidWidgetSession();
  assert.equal(widgets.reconcileLastNotifiedTimestamp(), 12345);
  assert.equal(widgets.getAndroidWidgetStatus(), null);
  assert.equal(await widgets.triggerAndroidWidgetSync(true), null);
  assert.equal(calls.syncConfig.length, 0);
  assert.equal(calls.refreshWidgets, 0);
  assert.equal(calls.clearSession, 0);
});

test("syncWidgetConfig forwards an explicit empty courses array to clear native courses", () => {
  const { widgets, calls, setCachedCourses } = loadWidgetsModule();
  setCachedCourses([]);

  widgets.syncWidgetConfig({ courses: [] }, { refresh: true });

  assert.equal(calls.syncConfig.length, 1);
  assert.deepEqual(structuredClone(calls.syncConfig[0].courses), []);
  assert.equal(calls.refreshWidgets, 1);
});

test("clearAndroidWidgetSession propagates native failure and notification slot helpers delegate to native", () => {
  const {
    widgets,
    calls,
    setJsLastNotified,
    setClearSessionResult,
    setReserveSlotResult,
  } = loadWidgetsModule();

  assert.equal(widgets.clearAndroidWidgetSession(), true);
  setClearSessionResult(false);
  assert.equal(widgets.clearAndroidWidgetSession(), false);

  setJsLastNotified(1700001000000);
  assert.equal(widgets.tryReserveAndroidNotificationSlot(1700005000000), 7);
  assert.deepEqual(calls.reserveSlot, [[1700005000000, 1700001000000]]);

  setReserveSlotResult(null);
  assert.equal(widgets.tryReserveAndroidNotificationSlot(1700005001000), null);

  assert.equal(widgets.completeAndroidNotificationSlot(7, 1700005002000), true);
  assert.equal(widgets.releaseAndroidNotificationSlot(7), true);
  assert.deepEqual(calls.completeSlot, [[7, 1700005002000]]);
  assert.equal(calls.releaseSlot, 1);
});

test("KeyProvider setApiKey unconditionally clears native widget session and fails closed when cleanup fails", async () => {
  const React = require("react");
  const { act, create } = require("react-test-renderer");

  const filename = path.resolve("src/providers/keyProvider.tsx");
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
    fileName: filename,
  }).outputText;

  let clearWidgetResult = false;
  const calls = {
    clearWidgetSession: 0,
    setStoredApiKey: [],
    syncWidgetConfig: 0,
    setPendingReset: [],
  };

  const mod = { exports: {} };
  vm.runInNewContext(code, {
    exports: mod.exports,
    module: mod,
    console,
    React,
    require: (id) => {
      if (id === "react") return React;
      if (id.startsWith("@expo-google-fonts/")) return {};
      if (id === "expo-font") return { useFonts: () => [true, null] };
      if (id === "uniwind") return { Uniwind: { setTheme: () => {} } };
      if (id === "@/src/db/schema") {
        return { threadsTable: { __name: "threads" } };
      }
      if (id === "@/src/lib/drafts") {
        return { clearAllDrafts: () => {} };
      }
      if (id === "@/src/providers/dbProvider") {
        return { useOptionalDb: () => null };
      }
      if (id === "@/src/lib/storage") {
        return {
          initStorage: async () => {},
          getApiKey: async () => null,
          setApiKey: async (key) => {
            calls.setStoredApiKey.push(key);
          },
          clearApiKey: async () => {},
          clearCourseCache: () => {},
          clearLastNotifiedTimestamp: () => {},
          clearUserProfile: () => {},
          getThemePreference: () => "system",
          isPendingWidgetSessionReset: () => {
            throw new Error("storage unreadable");
          },
          setPendingWidgetSessionReset: (val) => {
            calls.setPendingReset.push(val);
          },
        };
      }
      if (id === "@/src/lib/effect/runtime") {
        return { useOptionalAppRuntime: () => null };
      }
      if (id === "@/src/lib/effect/session") {
        return {
          SessionService: { use: () => null },
          setLiveSessionApiKey: () => 0,
          invalidateLiveSession: () => 1,
        };
      }
      if (id === "@/src/lib/effect/threadStore") {
        return { ThreadStore: { use: () => null } };
      }
      if (id === "@/src/lib/threadDetailStore") {
        return {
          clearParsedXmlCache: () => {},
          clearThreadDetailsCache: async () => {},
        };
      }
      if (id === "@/src/lib/widgets") {
        return {
          clearAndroidWidgetSession: () => {
            calls.clearWidgetSession += 1;
            return clearWidgetResult;
          },
          reconcileLastNotifiedTimestamp: () => 0,
          syncWidgetConfig: () => {
            calls.syncWidgetConfig += 1;
          },
        };
      }
      return require(id);
    },
  });

  const { KeyProvider, useApiKey } = mod.exports;
  let api;
  function Consumer() {
    api = useApiKey();
    return null;
  }

  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(KeyProvider, null, React.createElement(Consumer)),
    );
  });

  // Cleanup fails -> setApiKey MUST reject without storing the new key
  await assert.rejects(async () => {
    await act(async () => {
      await api.setApiKey("account-b-key");
    });
  }, /Failed to clear previous session widget data/);
  assert.equal(calls.clearWidgetSession, 1);
  assert.deepEqual(calls.setStoredApiKey, []);
  assert.equal(calls.syncWidgetConfig, 0);

  // Cleanup succeeds -> setApiKey stores the new key and syncs widget config
  clearWidgetResult = true;
  await act(async () => {
    await api.setApiKey("account-b-key");
  });
  assert.equal(calls.clearWidgetSession, 2);
  assert.deepEqual(calls.setStoredApiKey, ["account-b-key"]);
  assert.equal(calls.syncWidgetConfig, 1);
  assert.deepEqual(calls.setPendingReset, [false]);

  act(() => {
    renderer.unmount();
  });
});

test("KeyProvider clearApiKey wipes SQLite threads, drafts, and user.* keys on iOS and Android", async () => {
  const React = require("react");
  const { act, create } = require("react-test-renderer");

  const filename = path.resolve("src/providers/keyProvider.tsx");
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
    fileName: filename,
  }).outputText;

  const threadsTableSentinel = { __name: "threads" };
  const calls = {
    deletedTables: [],
    clearAllDrafts: 0,
    clearUserProfile: 0,
    clearCourseCache: 0,
    clearThreadDetailsCache: 0,
    clearLastNotifiedTimestamp: 0,
    invalidateThreadWriteSession: 0,
    clearStoredApiKey: 0,
  };

  const mockDb = {
    delete: async (table) => {
      calls.deletedTables.push(table);
    },
  };

  const mod = { exports: {} };
  vm.runInNewContext(code, {
    exports: mod.exports,
    module: mod,
    console,
    React,
    require: (id) => {
      if (id === "react") return React;
      if (id.startsWith("@expo-google-fonts/")) return {};
      if (id === "expo-font") return { useFonts: () => [true, null] };
      if (id === "uniwind") return { Uniwind: { setTheme: () => {} } };
      if (id === "@/src/db/schema") {
        return { threadsTable: threadsTableSentinel };
      }
      if (id === "@/src/lib/drafts") {
        return {
          clearAllDrafts: () => {
            calls.clearAllDrafts += 1;
          },
        };
      }
      if (id === "@/src/providers/dbProvider") {
        return { useOptionalDb: () => mockDb };
      }
      if (id === "@/src/lib/storage") {
        return {
          initStorage: async () => {},
          getApiKey: async () => "existing-key",
          setApiKey: async () => {},
          clearApiKey: async () => {
            calls.clearStoredApiKey += 1;
          },
          clearCourseCache: () => {
            calls.clearCourseCache += 1;
          },
          clearLastNotifiedTimestamp: () => {
            calls.clearLastNotifiedTimestamp += 1;
          },
          clearUserProfile: () => {
            calls.clearUserProfile += 1;
          },
          getThemePreference: () => "system",
          isPendingWidgetSessionReset: () => false,
          setPendingWidgetSessionReset: () => {},
        };
      }
      if (id === "@/src/lib/effect/runtime") {
        return { useOptionalAppRuntime: () => null };
      }
      if (id === "@/src/lib/effect/session") {
        return {
          SessionService: { use: () => null },
          setLiveSessionApiKey: () => 0,
          invalidateLiveSession: () => {
            calls.invalidateThreadWriteSession += 1;
            return 1;
          },
        };
      }
      if (id === "@/src/lib/effect/threadStore") {
        return { ThreadStore: { use: () => null } };
      }
      if (id === "@/src/lib/threadDetailStore") {
        return {
          clearParsedXmlCache: () => {},
          clearThreadDetailsCache: async () => {
            calls.clearThreadDetailsCache += 1;
          },
        };
      }
      if (id === "@/src/lib/widgets") {
        // Simulates iOS where clearAndroidWidgetSession is a no-op returning true
        return {
          clearAndroidWidgetSession: () => true,
          reconcileLastNotifiedTimestamp: () => 0,
          syncWidgetConfig: () => {},
        };
      }
      return require(id);
    },
  });

  const { KeyProvider, useApiKey } = mod.exports;
  let api;
  function Consumer() {
    api = useApiKey();
    return null;
  }

  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(KeyProvider, null, React.createElement(Consumer)),
    );
  });

  assert.equal(api.apiKey, "existing-key");

  await act(async () => {
    await api.clearApiKey();
  });

  assert.equal(api.apiKey, null);
  assert.equal(calls.clearStoredApiKey, 1);
  assert.equal(calls.invalidateThreadWriteSession, 1);
  assert.deepEqual(calls.deletedTables, [threadsTableSentinel]);
  assert.equal(calls.clearAllDrafts, 1);
  assert.equal(calls.clearUserProfile, 1);
  assert.equal(calls.clearCourseCache, 1);
  assert.equal(calls.clearThreadDetailsCache, 1);
  assert.equal(calls.clearLastNotifiedTimestamp, 1);

  act(() => {
    renderer.unmount();
  });
});
