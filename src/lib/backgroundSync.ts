import { inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/expo-sqlite/async";
import { Effect } from "effect";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";
import * as BackgroundTask from "expo-background-task";
import { openDatabaseSync } from "expo-sqlite";
import * as TaskManager from "expo-task-manager";
import * as schema from "@/src/db/schema";
import {
  isInSleepHours,
  requestNotificationPermissions,
  sendNewThreadNotification,
  shouldSendNotification,
} from "@/src/lib/notifications";
import { UserResponse } from "@/src/lib/schema";
import {
  cacheCourses,
  getApiKey,
  getCachedCourses,
  initStorage,
} from "@/src/lib/storage";
import {
  fetchThreadsFromApi,
  getThreadWriteSessionEpoch,
  isThreadAccessError,
  syncThreadsToDb,
} from "@/src/lib/threads";
import {
  completeAndroidNotificationSlot,
  releaseAndroidNotificationSlot,
  syncWidgetConfig,
  tryReserveAndroidNotificationSlot,
} from "@/src/lib/widgets";

export const TASK_NAME = "background-thread-sync";

let isTaskDefined = false;

function getBackgroundDb() {
  const expoDb = openDatabaseSync("edgo.db", { enableChangeListener: true });
  return drizzle(expoDb);
}

function fetchCoursesFromApi(apiKey: string) {
  return Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const request = HttpClientRequest.get("https://edstem.org/api/user").pipe(
      HttpClientRequest.bearerToken(apiKey),
      HttpClientRequest.acceptJson,
    );
    const response = yield* client.execute(request);
    return yield* HttpClientResponse.schemaBodyJson(UserResponse)(response);
  }).pipe(Effect.provide(FetchHttpClient.layer));
}

function defineBackgroundTask() {
  if (isTaskDefined) return;
  isTaskDefined = true;

  TaskManager.defineTask(TASK_NAME, async () => {
    try {
      await initStorage();
      const sessionEpoch = getThreadWriteSessionEpoch();
      const apiKey = await getApiKey();
      if (!apiKey) return BackgroundTask.BackgroundTaskResult.Failed;

      const isSessionValid = async () =>
        getThreadWriteSessionEpoch() === sessionEpoch &&
        (await getApiKey()) === apiKey;

      const db = getBackgroundDb();

      let courses = getCachedCourses();
      try {
        const response = await Effect.runPromise(fetchCoursesFromApi(apiKey));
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

      for (const course of courses) {
        try {
          if (!(await isSessionValid())) {
            return BackgroundTask.BackgroundTaskResult.Failed;
          }
          const response = await Effect.runPromise(
            fetchThreadsFromApi(course.id, { sort: "new" }),
          );
          if (!(await isSessionValid())) {
            return BackgroundTask.BackgroundTaskResult.Failed;
          }
          if (!response || response.threads.length === 0) continue;

          const apiIds = response.threads.map((t) => t.id);

          const existing = await db
            .select({ id: schema.threadsTable.id })
            .from(schema.threadsTable)
            .where(
              apiIds.length > 0
                ? inArray(schema.threadsTable.id, apiIds)
                : sql`1 = 0`,
            )
            .execute();

          const existingIds = new Set(existing.map((t) => t.id));
          const newThreads = response.threads.filter(
            (t) => !existingIds.has(t.id),
          );

          if (!(await isSessionValid())) {
            return BackgroundTask.BackgroundTaskResult.Failed;
          }
          const wrote = await syncThreadsToDb(
            db,
            course.id,
            response.threads as any,
            { sessionEpoch },
          );
          if (!wrote || !(await isSessionValid())) {
            return BackgroundTask.BackgroundTaskResult.Failed;
          }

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
                      getThreadWriteSessionEpoch() === sessionEpoch,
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
          if (isThreadAccessError(err)) {
            console.warn(
              `[backgroundSync] Skipping inaccessible course ${course.id}:`,
              err instanceof Error ? err.message : err,
            );
          } else {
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

export async function isBackgroundSyncRegistered(): Promise<boolean> {
  try {
    return await TaskManager.isTaskRegisteredAsync(TASK_NAME);
  } catch {
    return false;
  }
}
