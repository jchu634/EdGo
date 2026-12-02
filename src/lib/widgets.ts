import { Platform } from "react-native";
import {
  clearWidgetSessionNative,
  completeNotificationSlotNative,
  getWidgetLastNotifiedTimestampNative,
  getWidgetStatusNative,
  isEdGoWidgetsAvailable,
  refreshWidgetsNative,
  releaseNotificationSlotNative,
  syncWidgetConfigNative,
  triggerWidgetBackgroundSyncNative,
  tryReserveNotificationSlotNative,
  type WidgetConfigPayload,
  type WidgetCoursePayload,
  type WidgetStatus,
  type WidgetSyncOutcome,
} from "@/modules/edgo-widgets";
import {
  getCachedCourses,
  getLastNotifiedTimestamp,
  getNotificationSettings,
  getThemePreference,
  setLastNotifiedTimestamp,
} from "@/src/lib/storage";

export type { WidgetStatus, WidgetSyncOutcome };

export function isAndroidWidgetsSupported(): boolean {
  return Platform.OS === "android" && isEdGoWidgetsAvailable();
}

export function buildWidgetConfigFromStorage(
  overrides?: Partial<WidgetConfigPayload>,
): WidgetConfigPayload {
  const payload: WidgetConfigPayload = {};

  if (overrides?.courses !== undefined) {
    payload.courses = overrides.courses;
  } else {
    try {
      const courses = getCachedCourses();
      if (courses) {
        payload.courses = courses.map(
          (c): WidgetCoursePayload => ({
            id: c.id,
            code: c.code,
            name: c.name,
            status: c.status,
          }),
        );
      }
    } catch {
      // Storage may not be initialized yet
    }
  }

  if (overrides?.notifications !== undefined) {
    payload.notifications = overrides.notifications;
  } else {
    try {
      payload.notifications = getNotificationSettings();
    } catch {
      // Storage may not be initialized yet
    }
  }

  if (overrides?.themePreference !== undefined) {
    payload.themePreference = overrides.themePreference;
  } else {
    try {
      payload.themePreference = getThemePreference();
    } catch {
      // Storage may not be initialized yet
    }
  }

  if (overrides?.lastNotifiedTimestamp !== undefined) {
    payload.lastNotifiedTimestamp = overrides.lastNotifiedTimestamp;
  } else {
    try {
      const ts = getLastNotifiedTimestamp();
      if (ts > 0) {
        payload.lastNotifiedTimestamp = ts;
      }
    } catch {
      // Storage may not be initialized yet
    }
  }

  return payload;
}

export function syncWidgetConfig(
  overrides?: Partial<WidgetConfigPayload>,
  options?: { refresh?: boolean },
): void {
  if (!isAndroidWidgetsSupported()) return;
  try {
    const payload = buildWidgetConfigFromStorage(overrides);
    syncWidgetConfigNative(payload);
    if (options?.refresh) {
      refreshWidgetsNative();
    }
  } catch (err) {
    console.warn("[widgets] Failed to sync widget config:", err);
  }
}

export function refreshAndroidWidgets(): void {
  if (!isAndroidWidgetsSupported()) return;
  try {
    refreshWidgetsNative();
  } catch (err) {
    console.warn("[widgets] Failed to refresh widgets:", err);
  }
}

export function clearAndroidWidgetSession(): boolean {
  if (!isAndroidWidgetsSupported()) return true;
  try {
    return clearWidgetSessionNative();
  } catch (err) {
    console.warn("[widgets] Failed to clear widget session:", err);
    return false;
  }
}

export function tryReserveAndroidNotificationSlot(
  nowMs = Date.now(),
): number | null {
  if (!isAndroidWidgetsSupported()) return 0;
  let jsTs = 0;
  try {
    jsTs = getLastNotifiedTimestamp();
  } catch {
    jsTs = 0;
  }
  try {
    return tryReserveNotificationSlotNative(nowMs, jsTs);
  } catch (err) {
    console.warn("[widgets] Failed to reserve notification slot:", err);
    return 0;
  }
}

export function completeAndroidNotificationSlot(
  token: number,
  timestampMs: number,
): boolean {
  if (token <= 0 || !isAndroidWidgetsSupported()) return false;
  try {
    return completeNotificationSlotNative(token, timestampMs);
  } catch (err) {
    console.warn("[widgets] Failed to complete notification slot:", err);
    return false;
  }
}

export function releaseAndroidNotificationSlot(token: number): boolean {
  if (token <= 0 || !isAndroidWidgetsSupported()) return false;
  try {
    return releaseNotificationSlotNative(token);
  } catch (err) {
    console.warn("[widgets] Failed to release notification slot:", err);
    return false;
  }
}

/**
 * Reconciles the last-notified timestamp between JS MMKV storage and the native
 * Android widget sync agent so neither one duplicates notifications sent by the other.
 */
export function reconcileLastNotifiedTimestamp(): number {
  let jsTs = 0;
  try {
    jsTs = getLastNotifiedTimestamp();
  } catch {
    jsTs = 0;
  }

  if (!isAndroidWidgetsSupported()) {
    return jsTs;
  }

  try {
    const nativeTs = getWidgetLastNotifiedTimestampNative();
    const latest = Math.max(jsTs, nativeTs);
    if (latest > jsTs) {
      setLastNotifiedTimestamp(latest);
    }
    if (latest > nativeTs) {
      syncWidgetConfigNative({ lastNotifiedTimestamp: latest });
    }
    return latest;
  } catch (err) {
    console.warn("[widgets] Failed to reconcile notification timestamp:", err);
    return jsTs;
  }
}

export function getAndroidWidgetStatus(): WidgetStatus | null {
  if (!isAndroidWidgetsSupported()) return null;
  try {
    return getWidgetStatusNative();
  } catch (err) {
    console.warn("[widgets] Failed to read widget status:", err);
    return null;
  }
}

export async function triggerAndroidWidgetSync(
  force = true,
): Promise<WidgetSyncOutcome | null> {
  if (!isAndroidWidgetsSupported()) return null;
  try {
    syncWidgetConfig();
    const outcome = await triggerWidgetBackgroundSyncNative(force);
    reconcileLastNotifiedTimestamp();
    return outcome;
  } catch (err) {
    console.warn("[widgets] Failed to trigger widget background sync:", err);
    return null;
  }
}
