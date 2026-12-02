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
