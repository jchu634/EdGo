import { drizzle } from "drizzle-orm/expo-sqlite/async";
import * as BackgroundTask from "expo-background-task";
import { openDatabaseSync } from "expo-sqlite";
import * as TaskManager from "expo-task-manager";
import { EdApiClient } from "@/src/lib/effect/edApiClient";
import { isAccessError } from "@/src/lib/effect/errors";
import {
  type AppRuntime,
  createLiveAppRuntime,
} from "@/src/lib/effect/runtime";
import { getLiveSessionEpoch } from "@/src/lib/effect/session";
import { ThreadStore } from "@/src/lib/effect/threadStore";
import {
  isInSleepHours,
  requestNotificationPermissions,
  sendNewThreadNotification,
  shouldSendNotification,
} from "@/src/lib/notifications";
import {
  cacheCourses,
  getApiKey,
  getCachedCourses,
  initStorage,
} from "@/src/lib/storage";
import {
  completeAndroidNotificationSlot,
  releaseAndroidNotificationSlot,
  syncWidgetConfig,
  tryReserveAndroidNotificationSlot,
} from "@/src/lib/widgets";

const TASK_NAME = "background-thread-sync";

const SQLITE_PRAGMAS = "PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;";

let isTaskDefined = false;
let cachedBackgroundDb: ReturnType<typeof drizzle> | null = null;
let cachedBackgroundRuntime: AppRuntime | null = null;

function getBackgroundRuntime(): AppRuntime {
  if (cachedBackgroundRuntime) return cachedBackgroundRuntime;
  if (!cachedBackgroundDb) {
    const expoDb = openDatabaseSync("edgo.db", { enableChangeListener: true });
    expoDb.execSync(SQLITE_PRAGMAS);
    cachedBackgroundDb = drizzle(expoDb);
  }
  cachedBackgroundRuntime = createLiveAppRuntime(cachedBackgroundDb);
  return cachedBackgroundRuntime;
}

function defineBackgroundTask() {
  if (isTaskDefined) return;
  isTaskDefined = true;

  TaskManager.defineTask(TASK_NAME, async () => {
    try {
      await initStorage();
      const sessionEpoch = getLiveSessionEpoch();
      const apiKey = await getApiKey();
      if (!apiKey) return BackgroundTask.BackgroundTaskResult.Failed;

      const isSessionValid = async () =>
        getLiveSessionEpoch() === sessionEpoch &&
        (await getApiKey()) === apiKey;

      const runtime = getBackgroundRuntime();

      let courses = getCachedCourses();
      try {
        const response = await runtime.runPromise(
          EdApiClient.use((api) => api.getUserAndCourses({ apiKey })),
        );
        const mapped = response.courses.map((c) => c.course);
        if (!(await isSessionValid())) {
          return BackgroundTask.BackgroundTaskResult.Failed;
        }
        cacheCourses(mapped);
        courses = mapped;
      } catch {
        if (!(await isSessionValid())) {
          return BackgroundTask.BackgroundTaskResult.Failed;
        }
        // Fall back to cached courses
      }

      if (!courses || courses.length === 0) {
        if (!(await isSessionValid())) {
          return BackgroundTask.BackgroundTaskResult.Failed;
        }
        syncWidgetConfig(courses ? { courses: [] } : undefined, {
          refresh: true,
        });
        return BackgroundTask.BackgroundTaskResult.Success;
      }

      let hasNotifiedInRun = false;
      let syncedAnyCourse = false;
      let hadNonAccessError = false;

      for (const course of courses) {
        try {
          if (!(await isSessionValid())) {
            return BackgroundTask.BackgroundTaskResult.Failed;
          }
          const readStateVersion = await runtime.runPromise(
            ThreadStore.use((store) => store.captureReadStateVersion()),
          );
          const response = await runtime.runPromise(
            EdApiClient.use((api) =>
              api.getThreads(course.id, { sort: "new", apiKey }),
            ),
          );
          if (!(await isSessionValid())) {
            return BackgroundTask.BackgroundTaskResult.Failed;
          }
          if (!response || response.threads.length === 0) {
            syncedAnyCourse = true;
            continue;
          }

          const apiIds = response.threads.map((t) => t.id);

          const existingIds = await runtime.runPromise(
            ThreadStore.use((store) => store.getExistingThreadIds(apiIds)),
          );
          const newThreads = response.threads.filter(
            (t) => !existingIds.has(t.id),
          );

          if (!(await isSessionValid())) {
            return BackgroundTask.BackgroundTaskResult.Failed;
          }
          const wrote = await runtime.runPromise(
            ThreadStore.use((store) =>
              store.upsertThreads(course.id, response.threads, {
                sessionEpoch,
                readStateVersion,
              }),
            ),
          );
          if (!wrote || !(await isSessionValid())) {
            return BackgroundTask.BackgroundTaskResult.Failed;
          }
          syncedAnyCourse = true;

          if (
            !hasNotifiedInRun &&
            newThreads.length > 0 &&
            shouldSendNotification() &&
            !isInSleepHours()
          ) {
            if (!(await isSessionValid())) {
              return BackgroundTask.BackgroundTaskResult.Failed;
            }
            const reservationToken = tryReserveAndroidNotificationSlot();
            if (reservationToken !== null) {
              try {
                await sendNewThreadNotification(
                  course.code,
                  newThreads.length,
                  course.id,
                  {
                    shouldRecordTimestamp: () =>
                      getLiveSessionEpoch() === sessionEpoch,
                    skipNativeTimestampSync: true,
                  },
                );
                completeAndroidNotificationSlot(reservationToken, Date.now());
                hasNotifiedInRun = true;
              } catch (notifErr) {
                releaseAndroidNotificationSlot(reservationToken);
                throw notifErr;
              }
            }
          }
        } catch (err) {
          if (isAccessError(err)) {
            console.warn(
              `[backgroundSync] Skipping inaccessible course ${course.id}:`,
              err instanceof Error ? err.message : err,
            );
          } else {
            hadNonAccessError = true;
            console.error(
              `[backgroundSync] Error syncing course ${course.id}:`,
              err,
            );
          }
        }
      }

      if (!(await isSessionValid())) {
        return BackgroundTask.BackgroundTaskResult.Failed;
      }
      if (hadNonAccessError && !syncedAnyCourse) {
        return BackgroundTask.BackgroundTaskResult.Failed;
      }
      syncWidgetConfig(undefined, { refresh: true });

      return BackgroundTask.BackgroundTaskResult.Success;
    } catch (err) {
      console.error("[backgroundSync] Task failed:", err);
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

defineBackgroundTask();

export async function registerBackgroundSyncTask(): Promise<void> {
  const apiKey = await getApiKey();
  if (!apiKey) return;

  await requestNotificationPermissions();

  try {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(TASK_NAME);
    if (isRegistered) {
      await BackgroundTask.unregisterTaskAsync(TASK_NAME);
    }
    await BackgroundTask.registerTaskAsync(TASK_NAME, {
      minimumInterval: 60,
    });
  } catch (err) {
    console.error("[backgroundSync] Failed to register task:", err);
  }
}

export async function unregisterBackgroundSyncTask(): Promise<void> {
  try {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(TASK_NAME);
    if (isRegistered) {
      await BackgroundTask.unregisterTaskAsync(TASK_NAME);
    }
  } catch (err) {
    console.error("[backgroundSync] Failed to unregister task:", err);
  }
}
