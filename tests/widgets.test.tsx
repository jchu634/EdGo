import { act, render, waitFor } from "@testing-library/react-native";
import { Platform } from "react-native";

const mockState = {
  nativeAvailable: true,
  clearSessionResult: true,
  reserveSlotResult: 7 as number | null,
  nativeLastNotified: 0,
  jsLastNotified: 0,
  cachedCourses: [
    { id: 101, code: "CS101", name: "Intro to CS", status: "active" },
    { id: 202, code: "MATH201", name: "Linear Algebra", status: "archived" },
  ] as Array<{ id: number; code: string; name: string; status: string }>,
  storedApiKey: null as string | null,
  isPendingResetThrows: false,
  calls: {
    syncConfig: [] as Array<Record<string, unknown>>,
    refreshWidgets: 0,
    clearSession: 0,
    triggerSync: [] as boolean[],
    reserveSlot: [] as Array<[number, number]>,
    completeSlot: [] as Array<[number, number]>,
    releaseSlot: 0,
    setStoredApiKey: [] as string[],
    clearStoredApiKey: 0,
    clearAllDrafts: 0,
    clearCourseCache: 0,
    clearLastNotifiedTimestamp: 0,
    clearUserProfile: 0,
    setPendingReset: [] as boolean[],
    invalidateLiveSession: 0,
    threadStoreClearAll: 0,
  },
};

function resetMockState() {
  mockState.nativeAvailable = true;
  mockState.clearSessionResult = true;
  mockState.reserveSlotResult = 7;
  mockState.nativeLastNotified = 0;
  mockState.jsLastNotified = 0;
  mockState.cachedCourses = [
    { id: 101, code: "CS101", name: "Intro to CS", status: "active" },
    { id: 202, code: "MATH201", name: "Linear Algebra", status: "archived" },
  ];
  mockState.storedApiKey = null;
  mockState.isPendingResetThrows = false;
  mockState.calls.syncConfig = [];
  mockState.calls.refreshWidgets = 0;
  mockState.calls.clearSession = 0;
  mockState.calls.triggerSync = [];
  mockState.calls.reserveSlot = [];
  mockState.calls.completeSlot = [];
  mockState.calls.releaseSlot = 0;
  mockState.calls.setStoredApiKey = [];
  mockState.calls.clearStoredApiKey = 0;
  mockState.calls.clearAllDrafts = 0;
  mockState.calls.clearCourseCache = 0;
  mockState.calls.clearLastNotifiedTimestamp = 0;
  mockState.calls.clearUserProfile = 0;
  mockState.calls.setPendingReset = [];
  mockState.calls.invalidateLiveSession = 0;
  mockState.calls.threadStoreClearAll = 0;
}

jest.mock("expo-font", () => ({
  useFonts: () => [true, null],
}));

jest.mock("@/modules/edgo-widgets", () => ({
  isEdGoWidgetsAvailable: () => mockState.nativeAvailable,
  syncWidgetConfigNative: (payload: Record<string, unknown>) => {
    mockState.calls.syncConfig.push(payload);
    if (typeof payload.lastNotifiedTimestamp === "number") {
      mockState.nativeLastNotified = Math.max(
        mockState.nativeLastNotified,
        payload.lastNotifiedTimestamp,
      );
    }
  },
  refreshWidgetsNative: () => {
    mockState.calls.refreshWidgets += 1;
  },
  clearWidgetSessionNative: () => {
    mockState.calls.clearSession += 1;
    return mockState.clearSessionResult;
  },
  tryReserveNotificationSlotNative: (nowMs: number, jsTs: number) => {
    mockState.calls.reserveSlot.push([nowMs, jsTs]);
    return mockState.reserveSlotResult;
  },
  completeNotificationSlotNative: (token: number, tsVal: number) => {
    mockState.calls.completeSlot.push([token, tsVal]);
    return true;
  },
  releaseNotificationSlotNative: () => {
    mockState.calls.releaseSlot += 1;
    return true;
  },
  getWidgetLastNotifiedTimestampNative: () => mockState.nativeLastNotified,
  getWidgetStatusNative: () => ({
    activeWidgetCount: 2,
    lastSyncAt: 1700000000000,
    lastSyncStatus: "ok",
    lastSyncNewThreads: 3,
    lastNotifiedTimestamp: mockState.nativeLastNotified,
  }),
  triggerWidgetBackgroundSyncNative: async (force: boolean) => {
    mockState.calls.triggerSync.push(force);
    mockState.nativeLastNotified = 1700005000000;
    return {
      executed: true,
      status: "ok",
      syncedCourses: 1,
      upsertedThreads: 12,
      newThreadsCount: 1,
      notified: true,
    };
  },
}));

jest.mock("@/src/lib/storage", () => ({
  initStorage: async () => {},
  getApiKey: async () => mockState.storedApiKey,
  setApiKey: async (key: string) => {
    mockState.calls.setStoredApiKey.push(key);
  },
  clearApiKey: async () => {
    mockState.calls.clearStoredApiKey += 1;
  },
  getCachedCourses: () => mockState.cachedCourses,
  getNotificationSettings: () => ({
    enabled: true,
    frequency: "every_4_hours",
    sleepHoursEnabled: true,
    sleepHoursStart: 23,
    sleepHoursEnd: 6,
  }),
  getThemePreference: () => "dark",
  getLastNotifiedTimestamp: () => mockState.jsLastNotified,
  setLastNotifiedTimestamp: (tsVal: number) => {
    mockState.jsLastNotified = tsVal;
  },
  clearCourseCache: () => {
    mockState.calls.clearCourseCache += 1;
  },
  clearLastNotifiedTimestamp: () => {
    mockState.calls.clearLastNotifiedTimestamp += 1;
  },
  clearUserProfile: () => {
    mockState.calls.clearUserProfile += 1;
  },
  isPendingWidgetSessionReset: () => {
    if (mockState.isPendingResetThrows) {
      throw new Error("storage unreadable");
    }
    return false;
  },
  setPendingWidgetSessionReset: (val: boolean) => {
    mockState.calls.setPendingReset.push(val);
  },
}));

jest.mock("@/src/lib/drafts", () => ({
  clearAllDrafts: () => {
    mockState.calls.clearAllDrafts += 1;
  },
}));

jest.mock("@/src/lib/threadDetailStore", () => ({
  clearParsedXmlCache: jest.fn(),
}));

const mockStore = {
  clearAll: () => {
    mockState.calls.threadStoreClearAll += 1;
  },
};
const mockRuntime = {
  runPromise: async (
    program: { __useThreadStore?: (s: typeof mockStore) => unknown } | null,
  ) => {
    if (program && typeof program.__useThreadStore === "function") {
      return program.__useThreadStore(mockStore);
    }
    return undefined;
  },
};

jest.mock("@/src/lib/effect/runtime", () => ({
  useAppRuntime: () => mockRuntime,
}));

jest.mock("@/src/lib/effect/session", () => ({
  SessionService: { use: () => null },
  setLiveSessionApiKey: () => 0,
  invalidateLiveSession: () => {
    mockState.calls.invalidateLiveSession += 1;
    return 1;
  },
}));

jest.mock("@/src/lib/effect/threadStore", () => ({
  ThreadStore: {
    use: (fn: (s: typeof mockStore) => unknown) => ({ __useThreadStore: fn }),
  },
}));

import * as widgets from "@/src/lib/widgets";
import {
  AuthSessionProvider,
  useAuthSession,
} from "@/src/providers/authSessionProvider";

const originalPlatformOs = Platform.OS;

describe("widgets bridge", () => {
  beforeEach(() => {
    resetMockState();
    Object.defineProperty(Platform, "OS", {
      value: "android",
      configurable: true,
    });
  });

  afterAll(() => {
    Object.defineProperty(Platform, "OS", {
      value: originalPlatformOs,
      configurable: true,
    });
  });

  test("syncWidgetConfig serializes courses, notifications, theme, and refreshes when requested", () => {
    mockState.jsLastNotified = 1700001000000;

    widgets.syncWidgetConfig(undefined, { refresh: true });

    expect(mockState.calls.syncConfig).toHaveLength(1);
    expect(mockState.calls.syncConfig[0]).toEqual({
      courses: [
        { id: 101, code: "CS101", name: "Intro to CS", status: "active" },
        {
          id: 202,
          code: "MATH201",
          name: "Linear Algebra",
          status: "archived",
        },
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
    expect(mockState.calls.refreshWidgets).toBe(1);
  });

  test("reconcileLastNotifiedTimestamp merges JS and native timestamps bidirectionally", () => {
    mockState.jsLastNotified = 1000;
    mockState.nativeLastNotified = 5000;
    expect(widgets.reconcileLastNotifiedTimestamp()).toBe(5000);
    expect(mockState.jsLastNotified).toBe(5000);

    mockState.jsLastNotified = 9000;
    expect(widgets.reconcileLastNotifiedTimestamp()).toBe(9000);
    expect(mockState.nativeLastNotified).toBe(9000);
  });

  test("triggerAndroidWidgetSync syncs config, runs native sync, and reconciles timestamps", async () => {
    const outcome = await widgets.triggerAndroidWidgetSync(true);

    expect(outcome?.executed).toBe(true);
    expect(outcome?.notified).toBe(true);
    expect(mockState.calls.triggerSync).toEqual([true]);
    expect(mockState.jsLastNotified).toBe(1700005000000);
  });

  test("no-ops cleanly on non-Android platforms", async () => {
    Object.defineProperty(Platform, "OS", {
      value: "ios",
      configurable: true,
    });
    mockState.nativeAvailable = false;
    mockState.jsLastNotified = 12345;

    expect(widgets.isAndroidWidgetsSupported()).toBe(false);
    widgets.syncWidgetConfig(undefined, { refresh: true });
    widgets.refreshAndroidWidgets();
    widgets.clearAndroidWidgetSession();
    expect(widgets.reconcileLastNotifiedTimestamp()).toBe(12345);
    expect(widgets.getAndroidWidgetStatus()).toBeNull();
    expect(await widgets.triggerAndroidWidgetSync(true)).toBeNull();
    expect(mockState.calls.syncConfig).toHaveLength(0);
    expect(mockState.calls.refreshWidgets).toBe(0);
    expect(mockState.calls.clearSession).toBe(0);
  });

  test("syncWidgetConfig forwards an explicit empty courses array to clear native courses", () => {
    mockState.cachedCourses = [];

    widgets.syncWidgetConfig({ courses: [] }, { refresh: true });

    expect(mockState.calls.syncConfig).toHaveLength(1);
    expect(mockState.calls.syncConfig[0].courses).toEqual([]);
    expect(mockState.calls.refreshWidgets).toBe(1);
  });

  test("clearAndroidWidgetSession propagates native failure and notification slot helpers delegate to native", () => {
    expect(widgets.clearAndroidWidgetSession()).toBe(true);
    mockState.clearSessionResult = false;
    expect(widgets.clearAndroidWidgetSession()).toBe(false);

    mockState.jsLastNotified = 1700001000000;
    expect(widgets.tryReserveAndroidNotificationSlot(1700005000000)).toBe(7);
    expect(mockState.calls.reserveSlot).toEqual([
      [1700005000000, 1700001000000],
    ]);

    mockState.reserveSlotResult = null;
    expect(widgets.tryReserveAndroidNotificationSlot(1700005001000)).toBeNull();

    expect(widgets.completeAndroidNotificationSlot(7, 1700005002000)).toBe(
      true,
    );
    expect(widgets.releaseAndroidNotificationSlot(7)).toBe(true);
    expect(mockState.calls.completeSlot).toEqual([[7, 1700005002000]]);
    expect(mockState.calls.releaseSlot).toBe(1);
  });
});

describe("AuthSessionProvider widget & session lifecycle", () => {
  beforeEach(() => {
    resetMockState();
    Object.defineProperty(Platform, "OS", {
      value: "android",
      configurable: true,
    });
  });

  test("setApiKey unconditionally clears native widget session and fails closed when cleanup fails", async () => {
    mockState.isPendingResetThrows = true;
    mockState.clearSessionResult = false;

    let api!: ReturnType<typeof useAuthSession>;
    function Consumer() {
      api = useAuthSession();
      return null;
    }

    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const screen = await render(
        <AuthSessionProvider>
          <Consumer />
        </AuthSessionProvider>,
      );

      await waitFor(() => {
        expect(api).toBeDefined();
      });

      // Cleanup fails -> setApiKey MUST reject without storing the new key
      let caught: unknown;
      await act(async () => {
        try {
          await api.setApiKey("account-b-key");
        } catch (err) {
          caught = err;
        }
      });
      expect(caught).toBeInstanceOf(Error);
      expect((caught as Error).message).toMatch(
        /Failed to clear previous session widget data/,
      );
      expect(mockState.calls.clearSession).toBe(1);
      expect(mockState.calls.setStoredApiKey).toEqual([]);
      expect(mockState.calls.syncConfig).toHaveLength(0);

      // Cleanup succeeds -> setApiKey stores the new key and syncs widget config
      mockState.clearSessionResult = true;
      await act(async () => {
        await api.setApiKey("account-b-key");
      });
      expect(mockState.calls.clearSession).toBe(2);
      expect(mockState.calls.setStoredApiKey).toEqual(["account-b-key"]);
      expect(mockState.calls.syncConfig).toHaveLength(1);
      expect(mockState.calls.setPendingReset).toEqual([false]);

      await screen.unmount();
    } finally {
      errorSpy.mockRestore();
    }
  });

  test("clearApiKey wipes SQLite threads via ThreadStore, drafts, and user.* keys on iOS and Android", async () => {
    Object.defineProperty(Platform, "OS", {
      value: "ios",
      configurable: true,
    });
    mockState.storedApiKey = "existing-key";

    let api!: ReturnType<typeof useAuthSession>;
    function Consumer() {
      api = useAuthSession();
      return null;
    }

    const screen = await render(
      <AuthSessionProvider>
        <Consumer />
      </AuthSessionProvider>,
    );

    await waitFor(() => {
      expect(api?.apiKey).toBe("existing-key");
    });

    await act(async () => {
      await api.clearApiKey();
    });

    expect(api.apiKey).toBeNull();
    expect(mockState.calls.clearStoredApiKey).toBe(1);
    expect(mockState.calls.invalidateLiveSession).toBe(1);
    expect(mockState.calls.threadStoreClearAll).toBe(1);
    expect(mockState.calls.clearAllDrafts).toBe(1);
    expect(mockState.calls.clearUserProfile).toBe(1);
    expect(mockState.calls.clearCourseCache).toBe(1);
    expect(mockState.calls.clearLastNotifiedTimestamp).toBe(1);

    await screen.unmount();
  });
});
