import { Schema } from "effect";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { createMMKV, type MMKV } from "react-native-mmkv";
import {
  Course,
  type CourseCategory,
  type CourseRoleName,
} from "@/src/lib/schema";

type CourseT = Schema.Schema.Type<typeof Course>;

let courseCache: MMKV | null = null;
let draftsStore: MMKV | null = null;
export let settings: MMKV | null = null;

// In-memory memoization for course metadata & roles so renders never re-parse
// or re-decode MMKV JSON. `undefined` means cold (not yet loaded from MMKV).
let memoizedCourses: CourseT[] | null | undefined;
let memoizedCoursesById: Map<number, CourseT> | null = null;
let memoizedCourseRoles: Record<string, CourseRoleName> | null | undefined;

const API_KEY_KEY = "edstem_bearer_token";
const ENCRYPTION_KEY_STORE_KEY = "mmkv_encryption_key";

function requireStore(store: MMKV | null, name: string): MMKV {
  if (!store) {
    throw new Error(
      `Storage not initialized: ${name}. Call initStorage() first.`,
    );
  }
  return store;
}

async function getOrCreateEncryptionKey(): Promise<string> {
  let key = await SecureStore.getItemAsync(ENCRYPTION_KEY_STORE_KEY);
  if (!key) {
    const bytes = Crypto.getRandomBytes(16);
    key = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    await SecureStore.setItemAsync(ENCRYPTION_KEY_STORE_KEY, key, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  }
  return key;
}

export async function initStorage(): Promise<void> {
  if (courseCache && settings && draftsStore) return;

  const encryptionKey = await getOrCreateEncryptionKey();
  if (!courseCache) {
    courseCache = createMMKV({
      id: "courseCache",
      encryptionKey: encryptionKey,
      encryptionType: "AES-128",
    });
  }
  if (!settings) {
    settings = createMMKV({
      id: "settings",
      encryptionKey: encryptionKey,
      encryptionType: "AES-128",
    });
  }
  if (!draftsStore) {
    try {
      draftsStore = createMMKV({
        id: "draftsStore",
        encryptionKey: encryptionKey,
        encryptionType: "AES-128",
      });
    } catch (err) {
      console.error("[storage] Failed to initialize draftsStore:", err);
    }
  }
}

export function getDraftsStore(): MMKV {
  return requireStore(draftsStore, "draftsStore");
}

export async function getApiKey(): Promise<string | null> {
  return SecureStore.getItemAsync(API_KEY_KEY);
}

export async function setApiKey(key: string): Promise<void> {
  await SecureStore.setItemAsync(API_KEY_KEY, key, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

export async function clearApiKey(): Promise<void> {
  await SecureStore.deleteItemAsync(API_KEY_KEY);
}

function rebuildCoursesIndex(courses: CourseT[] | null): void {
  if (!courses) {
    memoizedCoursesById = null;
    return;
  }
  const map = new Map<number, CourseT>();
  for (const course of courses) {
    map.set(course.id, course);
  }
  memoizedCoursesById = map;
}

export function clearCourseCache(): void {
  requireStore(courseCache, "courseCache").clearAll();
  memoizedCourses = null;
  memoizedCoursesById = null;
  memoizedCourseRoles = null;
}

export function cacheCourses(courses: CourseT[]): void {
  requireStore(courseCache, "courseCache").set(
    "courses",
    JSON.stringify(courses),
  );
  const copy = [...courses];
  memoizedCourses = copy;
  rebuildCoursesIndex(copy);
}

export function getCachedCourses(): CourseT[] | null {
  if (memoizedCourses !== undefined) {
    return memoizedCourses;
  }
  const cache = requireStore(courseCache, "courseCache");
  const raw = cache.getString("courses");
  if (!raw) {
    memoizedCourses = null;
    memoizedCoursesById = null;
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    const validated = Schema.decodeUnknownSync(Schema.Array(Course))(parsed);
    const copy = [...validated];
    memoizedCourses = copy;
    rebuildCoursesIndex(copy);
    return copy;
  } catch {
    cache.remove("courses");
    memoizedCourses = null;
    memoizedCoursesById = null;
    return null;
  }
}

export function getCachedCourse(courseId: number): CourseT | null {
  if (memoizedCourses === undefined) {
    getCachedCourses();
  }
  return memoizedCoursesById?.get(courseId) ?? null;
}

const VALID_ROLES = new Set<CourseRoleName>([
  "student",
  "mentor",
  "tutor",
  "staff",
  "admin",
]);

export function cacheCourseRoles(roles: Record<number, CourseRoleName>): void {
  requireStore(courseCache, "courseCache").set(
    "course_roles",
    JSON.stringify(roles),
  );
  const normalized: Record<string, CourseRoleName> = {};
  for (const [id, role] of Object.entries(roles)) {
    if (VALID_ROLES.has(role)) {
      normalized[id] = role;
    }
  }
  memoizedCourseRoles = normalized;
}

export function getCachedCourseRole(courseId: number): CourseRoleName | null {
  if (memoizedCourseRoles === undefined) {
    const cache = requireStore(courseCache, "courseCache");
    const raw = cache.getString("course_roles");
    if (!raw) {
      memoizedCourseRoles = null;
    } else {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const normalized: Record<string, CourseRoleName> = {};
        for (const [id, value] of Object.entries(parsed)) {
          if (
            typeof value === "string" &&
            VALID_ROLES.has(value as CourseRoleName)
          ) {
            normalized[id] = value as CourseRoleName;
          }
        }
        memoizedCourseRoles = normalized;
      } catch {
        cache.remove("course_roles");
        memoizedCourseRoles = null;
      }
    }
  }
  return memoizedCourseRoles?.[String(courseId)] ?? null;
}

export function isStaffRole(role: CourseRoleName | null | undefined): boolean {
  return role === "admin" || role === "staff" || role === "tutor";
}

export function setCurrentUser(user: {
  id: number;
  name: string;
  email?: string;
  avatar?: string | null;
}): void {
  const s = requireStore(settings, "settings");
  s.set("user.id", user.id);
  s.set("user.name", user.name);
  if (user.email !== undefined) {
    s.set("user.email", user.email);
  }
  if (user.avatar) {
    s.set("user.avatar", user.avatar);
  } else {
    s.remove("user.avatar");
  }
}

export function clearUserProfile(): void {
  const s = requireStore(settings, "settings");
  s.remove("user.id");
  s.remove("user.name");
  s.remove("user.email");
  s.remove("user.avatar");
  s.remove("user.default_region");
  s.remove("user.country_code");
}

export function getCurrentUserId(): number | null {
  if (!settings) return null;
  const id = settings.getNumber("user.id");
  return typeof id === "number" && Number.isFinite(id) ? id : null;
}

export function getCurrentUserSummary(): {
  id: number;
  name: string;
  avatar: string | null;
} | null {
  const id = getCurrentUserId();
  if (id === null || !settings) return null;
  return {
    id,
    name: settings.getString("user.name") ?? "You",
    avatar: settings.getString("user.avatar") ?? null,
  };
}

export function getCachedCourseCategory(
  course_id: number,
): readonly Schema.Schema.Type<typeof CourseCategory>[] | null {
  return getCachedCourse(course_id)?.settings.discussion.categories ?? null;
}

export type NotificationFrequency = "hourly" | "every_4_hours" | "daily_6pm";

interface NotificationSettings {
  enabled: boolean;
  frequency: NotificationFrequency;
  sleepHoursEnabled: boolean;
  sleepHoursStart: number;
  sleepHoursEnd: number;
}

const NOTIFICATION_DEFAULTS: NotificationSettings = {
  enabled: true,
  frequency: "hourly",
  sleepHoursEnabled: true,
  sleepHoursStart: 23,
  sleepHoursEnd: 6,
};

const NOTIFICATION_FREQUENCIES: NotificationFrequency[] = [
  "hourly",
  "every_4_hours",
  "daily_6pm",
];

export function getNotificationSettings(): NotificationSettings {
  const s = requireStore(settings, "settings");
  const rawFrequency = s.getString("notifications.frequency");
  const frequency: NotificationFrequency = NOTIFICATION_FREQUENCIES.includes(
    rawFrequency as NotificationFrequency,
  )
    ? (rawFrequency as NotificationFrequency)
    : NOTIFICATION_DEFAULTS.frequency;
  return {
    enabled:
      s.getBoolean("notifications.enabled") ?? NOTIFICATION_DEFAULTS.enabled,
    frequency,
    sleepHoursEnabled:
      s.getBoolean("notifications.sleep_hours_enabled") ??
      NOTIFICATION_DEFAULTS.sleepHoursEnabled,
    sleepHoursStart:
      s.getNumber("notifications.sleep_hours_start") ??
      NOTIFICATION_DEFAULTS.sleepHoursStart,
    sleepHoursEnd:
      s.getNumber("notifications.sleep_hours_end") ??
      NOTIFICATION_DEFAULTS.sleepHoursEnd,
  };
}

export function setNotificationSetting<K extends keyof NotificationSettings>(
  key: K,
  value: NotificationSettings[K],
): void {
  const s = requireStore(settings, "settings");
  const storageKey = `notifications.${key === "sleepHoursEnabled" ? "sleep_hours_enabled" : key === "sleepHoursStart" ? "sleep_hours_start" : key === "sleepHoursEnd" ? "sleep_hours_end" : key}`;
  if (typeof value === "boolean") {
    s.set(storageKey, value);
  } else if (typeof value === "number") {
    s.set(storageKey, value);
  } else {
    s.set(storageKey, value as string);
  }
}

export function getLastNotifiedTimestamp(): number {
  return (
    requireStore(settings, "settings").getNumber(
      "notifications.last_notified",
    ) ?? 0
  );
}

export function setLastNotifiedTimestamp(ts: number): void {
  requireStore(settings, "settings").set("notifications.last_notified", ts);
}

export function clearLastNotifiedTimestamp(): void {
  requireStore(settings, "settings").remove("notifications.last_notified");
}

export function isPendingWidgetSessionReset(): boolean {
  if (!settings) return false;
  return Boolean(settings.getBoolean("widgets.pending_session_reset"));
}

export function setPendingWidgetSessionReset(pending: boolean): void {
  const s = requireStore(settings, "settings");
  if (pending) {
    s.set("widgets.pending_session_reset", true);
  } else {
    s.remove("widgets.pending_session_reset");
  }
}

export type ThemePreference = "system" | "light" | "dark";

const THEME_PREFERENCES: ThemePreference[] = ["system", "light", "dark"];

export function getThemePreference(): ThemePreference {
  const raw = requireStore(settings, "settings").getString("ui.theme");
  return THEME_PREFERENCES.includes(raw as ThemePreference)
    ? (raw as ThemePreference)
    : "system";
}

export function setThemePreference(theme: ThemePreference): void {
  requireStore(settings, "settings").set("ui.theme", theme);
}

export const DEVELOPER_SETTINGS_KEY = "user.developer_settings";
export const EXPERIMENTAL_WYSIWYG_EDITOR_KEY =
  "dev.experimental_wysiwyg_editor";
