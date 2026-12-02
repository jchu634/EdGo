import { type EventSubscription, requireOptionalNativeModule } from "expo";

export interface WidgetCoursePayload {
  id: number;
  code: string;
  name: string;
  status: string;
}

export interface WidgetNotificationConfigPayload {
  enabled: boolean;
  frequency: "hourly" | "every_4_hours" | "daily_6pm";
  sleepHoursEnabled: boolean;
  sleepHoursStart: number;
  sleepHoursEnd: number;
}

export interface WidgetConfigPayload {
  courses?: WidgetCoursePayload[];
  notifications?: WidgetNotificationConfigPayload;
  lastNotifiedTimestamp?: number;
  themePreference?: "system" | "light" | "dark";
}

export interface WidgetStatus {
  activeWidgetCount: number;
  lastSyncAt: number;
  lastSyncStatus: string;
  lastSyncNewThreads: number;
  lastNotifiedTimestamp: number;
}

export interface WidgetSyncOutcome {
  executed: boolean;
  status: string;
  syncedCourses: number;
  upsertedThreads: number;
  newThreadsCount: number;
  notified: boolean;
}

export interface WidgetSyncCompletedEvent {
  status: string;
  syncedCourses: number;
  newThreadsCount: number;
  notified: boolean;
}

interface EdGoWidgetsNativeModule {
  syncConfig(configJson: string): void;
  refreshWidgets(): void;
  clearSession(): boolean;
  tryReserveNotificationSlot?(nowMs: number, jsLastNotifiedMs: number): number;
  completeNotificationSlot?(token: number, timestampMs: number): boolean;
  releaseNotificationSlot?(token: number): boolean;
  getLastNotifiedTimestamp(): number;
  getWidgetStatus(): WidgetStatus;
  triggerBackgroundSync(force: boolean): Promise<WidgetSyncOutcome>;
  addListener?(
    eventName: "onWidgetSyncCompleted",
    listener: (event: WidgetSyncCompletedEvent) => void,
  ): EventSubscription;
}

const nativeModule =
  requireOptionalNativeModule<EdGoWidgetsNativeModule>("EdGoWidgets");

export function isEdGoWidgetsAvailable(): boolean {
  return nativeModule !== null;
}

export function syncWidgetConfigNative(config: WidgetConfigPayload): void {
  nativeModule?.syncConfig(JSON.stringify(config));
}

export function refreshWidgetsNative(): void {
  nativeModule?.refreshWidgets();
}

export function clearWidgetSessionNative(): boolean {
  if (!nativeModule) return true;
  return nativeModule.clearSession() !== false;
}

export function tryReserveNotificationSlotNative(
  nowMs: number,
  jsLastNotifiedMs: number,
): number | null {
  if (!nativeModule?.tryReserveNotificationSlot) return 0;
  const token = nativeModule.tryReserveNotificationSlot(
    nowMs,
    jsLastNotifiedMs,
  );
  return token > 0 ? token : null;
}

export function completeNotificationSlotNative(
  token: number,
  timestampMs: number,
): boolean {
  if (token <= 0) return false;
  return nativeModule?.completeNotificationSlot?.(token, timestampMs) ?? false;
}

export function releaseNotificationSlotNative(token: number): boolean {
  if (token <= 0) return false;
  return nativeModule?.releaseNotificationSlot?.(token) ?? false;
}

export function getWidgetLastNotifiedTimestampNative(): number {
  return nativeModule?.getLastNotifiedTimestamp() ?? 0;
}

export function getWidgetStatusNative(): WidgetStatus | null {
  return nativeModule?.getWidgetStatus() ?? null;
}

export async function triggerWidgetBackgroundSyncNative(
  force = true,
): Promise<WidgetSyncOutcome | null> {
  if (!nativeModule) return null;
  return nativeModule.triggerBackgroundSync(force);
}

export function addWidgetSyncCompletedListener(
  listener: (event: WidgetSyncCompletedEvent) => void,
): EventSubscription | null {
  if (!nativeModule?.addListener) return null;
  return nativeModule.addListener("onWidgetSyncCompleted", listener);
}
