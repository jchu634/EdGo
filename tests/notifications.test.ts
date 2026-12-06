const mockNotifSettings = {
  enabled: true,
  frequency: "hourly" as "hourly" | "every_4_hours" | "daily_6pm",
  sleepHoursEnabled: true,
  sleepHoursStart: 23,
  sleepHoursEnd: 6,
};
let mockReconciledTimestamp = 0;

jest.mock("expo-notifications", () => ({
  setNotificationHandler: jest.fn(),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getPermissionsAsync: jest.fn(async () => ({ granted: true })),
  scheduleNotificationAsync: jest.fn(async () => "notif-id"),
  addNotificationResponseReceivedListener: jest.fn(() => ({
    remove: jest.fn(),
  })),
}));

jest.mock("@/src/lib/storage", () => ({
  getNotificationSettings: () => mockNotifSettings,
  setLastNotifiedTimestamp: jest.fn(),
}));

jest.mock("@/src/lib/widgets", () => ({
  reconcileLastNotifiedTimestamp: () => mockReconciledTimestamp,
  syncWidgetConfig: jest.fn(),
}));

import * as Notifications from "expo-notifications";
import {
  isInSleepHours,
  requestNotificationPermissions,
  sendNewThreadNotification,
  sendSubmissionFailedNotification,
  shouldSendNotification,
} from "@/src/lib/notifications";
import { setLastNotifiedTimestamp } from "@/src/lib/storage";
import { syncWidgetConfig } from "@/src/lib/widgets";

function setLocalTime(
  year: number,
  monthIndex: number,
  day: number,
  hour: number,
  minute = 0,
) {
  jest.setSystemTime(new Date(year, monthIndex, day, hour, minute, 0, 0));
}

describe("notifications policy & scheduling", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockNotifSettings.enabled = true;
    mockNotifSettings.frequency = "hourly";
    mockNotifSettings.sleepHoursEnabled = true;
    mockNotifSettings.sleepHoursStart = 23;
    mockNotifSettings.sleepHoursEnd = 6;
    mockReconciledTimestamp = 0;
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("isInSleepHours handles disabled, equal bounds, overnight, and daytime windows", () => {
    // Overnight window: 23 -> 6
    setLocalTime(2026, 4, 10, 23, 0);
    expect(isInSleepHours()).toBe(true);
    setLocalTime(2026, 4, 10, 2, 30);
    expect(isInSleepHours()).toBe(true);
    setLocalTime(2026, 4, 10, 6, 0);
    expect(isInSleepHours()).toBe(false);
    setLocalTime(2026, 4, 10, 14, 0);
    expect(isInSleepHours()).toBe(false);

    // Daytime window: 9 -> 17
    mockNotifSettings.sleepHoursStart = 9;
    mockNotifSettings.sleepHoursEnd = 17;
    setLocalTime(2026, 4, 10, 9, 0);
    expect(isInSleepHours()).toBe(true);
    setLocalTime(2026, 4, 10, 16, 59);
    expect(isInSleepHours()).toBe(true);
    setLocalTime(2026, 4, 10, 17, 0);
    expect(isInSleepHours()).toBe(false);
    setLocalTime(2026, 4, 10, 8, 59);
    expect(isInSleepHours()).toBe(false);

    // Start === End -> never in sleep hours
    mockNotifSettings.sleepHoursStart = 12;
    mockNotifSettings.sleepHoursEnd = 12;
    setLocalTime(2026, 4, 10, 12, 0);
    expect(isInSleepHours()).toBe(false);

    // Disabled -> always false
    mockNotifSettings.sleepHoursEnabled = false;
    mockNotifSettings.sleepHoursStart = 23;
    mockNotifSettings.sleepHoursEnd = 6;
    setLocalTime(2026, 4, 10, 1, 0);
    expect(isInSleepHours()).toBe(false);
  });

  test("shouldSendNotification enforces enabled flag, hourly, every_4_hours, and daily_6pm schedules", () => {
    setLocalTime(2026, 4, 10, 15, 0);
    const now = Date.now();

    mockNotifSettings.enabled = false;
    expect(shouldSendNotification()).toBe(false);
    mockNotifSettings.enabled = true;

    // hourly
    mockNotifSettings.frequency = "hourly";
    mockReconciledTimestamp = now - 3_599_000;
    expect(shouldSendNotification()).toBe(false);
    mockReconciledTimestamp = now - 3_600_000;
    expect(shouldSendNotification()).toBe(true);

    // every_4_hours
    mockNotifSettings.frequency = "every_4_hours";
    mockReconciledTimestamp = now - 14_399_000;
    expect(shouldSendNotification()).toBe(false);
    mockReconciledTimestamp = now - 14_400_000;
    expect(shouldSendNotification()).toBe(true);

    // daily_6pm: window is 17:00..18:59 once per calendar day
    mockNotifSettings.frequency = "daily_6pm";
    mockReconciledTimestamp = 0;
    setLocalTime(2026, 4, 10, 16, 59);
    expect(shouldSendNotification()).toBe(false);
    setLocalTime(2026, 4, 10, 19, 0);
    expect(shouldSendNotification()).toBe(false);
    setLocalTime(2026, 4, 10, 18, 0);
    expect(shouldSendNotification()).toBe(true);

    // Already sent earlier today -> suppressed
    mockReconciledTimestamp = new Date(2026, 4, 10, 17, 5, 0, 0).getTime();
    expect(shouldSendNotification()).toBe(false);

    // Sent yesterday -> allowed today
    mockReconciledTimestamp = new Date(2026, 4, 9, 18, 0, 0, 0).getTime();
    expect(shouldSendNotification()).toBe(true);
  });

  test("sendNewThreadNotification formats singular/plural copy and respects recording & native sync options", async () => {
    setLocalTime(2026, 4, 10, 12, 0);
    await sendNewThreadNotification("CS101", 1, 101);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith({
      identifier: "course-101",
      content: {
        title: "New threads in CS101",
        body: "1 new discussion thread",
        data: { courseId: 101, type: "new_threads" },
      },
      trigger: null,
    });
    expect(setLastNotifiedTimestamp).toHaveBeenCalledWith(Date.now());
    expect(syncWidgetConfig).toHaveBeenCalledWith({
      lastNotifiedTimestamp: Date.now(),
    });

    jest.clearAllMocks();
    await sendNewThreadNotification("CS101", 3, 101, {
      shouldRecordTimestamp: () => false,
    });
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          body: "3 new discussion threads",
        }),
      }),
    );
    expect(setLastNotifiedTimestamp).not.toHaveBeenCalled();
    expect(syncWidgetConfig).not.toHaveBeenCalled();

    jest.clearAllMocks();
    await sendNewThreadNotification("CS101", 2, 101, {
      skipNativeTimestampSync: true,
    });
    expect(setLastNotifiedTimestamp).toHaveBeenCalledTimes(1);
    expect(syncWidgetConfig).not.toHaveBeenCalled();
  });

  test("sendSubmissionFailedNotification handles denied permissions, granted permissions, and scheduling errors", async () => {
    expect(await requestNotificationPermissions()).toBe(true);

    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      granted: false,
    });
    expect(
      await sendSubmissionFailedNotification({
        actionLabel: "reply",
        courseId: 101,
        threadNumber: 42,
        draftKey: "draft:new-comment:101:500:root",
      }),
    ).toBe(false);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      granted: true,
    });
    expect(
      await sendSubmissionFailedNotification({
        actionLabel: "reply",
        courseId: 101,
        threadNumber: 42,
        draftKey: "draft:new-comment:101:500:root",
      }),
    ).toBe(true);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: "failed-submission-draft:new-comment:101:500:root",
        content: expect.objectContaining({
          title: "Failed to send reply",
          data: {
            type: "submission_failed",
            courseId: 101,
            threadNumber: 42,
            draftKey: "draft:new-comment:101:500:root",
          },
        }),
      }),
    );

    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      (Notifications.getPermissionsAsync as jest.Mock).mockRejectedValueOnce(
        new Error("OS error"),
      );
      expect(
        await sendSubmissionFailedNotification({
          actionLabel: "thread",
          courseId: 101,
          draftKey: "draft:new-thread:101:abc",
        }),
      ).toBe(false);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
