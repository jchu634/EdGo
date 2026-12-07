import { desc, eq, sql } from "drizzle-orm";
import { useLiveQuery } from "drizzle-orm/expo-sqlite/async";
import { Effect, type Fiber } from "effect";
import { useEffect, useRef, useState } from "react";
import { threadsTable } from "@/src/db/schema";
import { EdApiClient } from "@/src/lib/effect/edApiClient";
import { isAccessError } from "@/src/lib/effect/errors";
import { useAppRuntime } from "@/src/lib/effect/runtime";
import { SessionService } from "@/src/lib/effect/session";
import { ThreadStore } from "@/src/lib/effect/threadStore";
import { interruptFiber } from "@/src/lib/utils";
import { refreshAndroidWidgets } from "@/src/lib/widgets";
import { useDb } from "@/src/providers/dbProvider";

const RECENT_SYNC_CONCURRENCY = 4;

export interface RecentThreadsCourseInput {
  readonly id: number;
  readonly status?: string;
}

export function syncRecentThreadsProgram(
  courseIds: readonly number[],
  perCourseLimit: number,
) {
  return Effect.gen(function* () {
    const session = yield* SessionService;
    const api = yield* EdApiClient;
    const store = yield* ThreadStore;

    const sessionEpoch = yield* session.getSessionEpoch();

    yield* Effect.forEach(
      courseIds,
      (courseId) =>
        Effect.gen(function* () {
          const readStateVersion = yield* store.captureReadStateVersion();
          const response = yield* api.getThreads(courseId, {
            sort: "new",
            limit: perCourseLimit,
          });
          if (response.threads.length > 0) {
            yield* store.upsertThreads(courseId, response.threads, {
              sessionEpoch,
              readStateVersion,
            });
          }
        }).pipe(
          Effect.catch((err) =>
            Effect.sync(() => {
              if (isAccessError(err)) {
                console.warn(
                  "[useRecentThreads] Skipping inaccessible course:",
                  courseId,
                  err instanceof Error ? err.message : err,
                );
                return;
              }
              console.error(
                "[useRecentThreads] Failed to sync course:",
                courseId,
                err,
              );
            }),
          ),
        ),
      { concurrency: RECENT_SYNC_CONCURRENCY },
    );

    const currentEpoch = yield* session.getSessionEpoch();
    return currentEpoch === sessionEpoch;
  });
}

export function useRecentThreads(
  courses: readonly RecentThreadsCourseInput[] | undefined,
  limit = 5,
) {
  const db = useDb();
  const runtime = useAppRuntime();
  const [loading, setLoading] = useState(false);
  const fiberRef = useRef<Fiber.Fiber<unknown, unknown> | null>(null);

  const { data: threads } = useLiveQuery(
    db
      .select()
      .from(threadsTable)
      .where(eq(threadsTable.isHidden, false))
      .orderBy(
        desc(
          sql`COALESCE(${threadsTable.updatedAt}, ${threadsTable.createdAt})`,
        ),
      )
      .limit(limit),
    [limit],
  );

  // Only sync active (non-archived) courses for recent threads
  const activeCourseKey = (courses ?? [])
    .filter((c) => c.status !== "archived")
    .map((c) => c.id)
    .join(",");
  const perCourseLimit = Math.min(limit, 15);

  useEffect(() => {
    const courseIds = activeCourseKey
      ? activeCourseKey.split(",").map((id) => Number(id))
      : [];
    if (courseIds.length === 0) {
      return;
    }
    let cancelled = false;
    setLoading(true);

    const program = syncRecentThreadsProgram(courseIds, perCourseLimit).pipe(
      Effect.tap((sessionStillValid) =>
        Effect.sync(() => {
          if (sessionStillValid) {
            refreshAndroidWidgets();
          }
        }),
      ),
      Effect.ensuring(
        Effect.sync(() => {
          if (!cancelled) setLoading(false);
        }),
      ),
    );

    fiberRef.current = runtime.runFork(program);

    return () => {
      cancelled = true;
      interruptFiber(fiberRef);
    };
  }, [runtime, activeCourseKey, perCourseLimit]);

  return {
    threads: threads ?? [],
    loading,
  };
}
