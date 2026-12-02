import { desc, eq, sql } from "drizzle-orm";
import { useLiveQuery } from "drizzle-orm/expo-sqlite/async";
import { Effect } from "effect";
import { useEffect, useState } from "react";
import { threadsTable } from "@/src/db/schema";
import {
  fetchThreadsFromApi,
  getThreadWriteSessionEpoch,
  isThreadAccessError,
  syncThreadsToDb,
} from "@/src/lib/threads";
import { refreshAndroidWidgets } from "@/src/lib/widgets";
import { useDb } from "@/src/providers/dbProvider";

export function useRecentThreads(
  courses: { id: number }[] | undefined,
  limit = 5,
) {
  console.debug("[useRecentThreads] called", {
    courseCount: courses?.length,
    limit,
  });
  const db = useDb();
  const [loading, setLoading] = useState(false);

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

  const courseKey = (courses ?? []).map((c) => c.id).join(",");
  const perCourseLimit = Math.min(limit, 15);

  useEffect(() => {
    if (!courses || courses.length === 0) {
      console.debug("[useRecentThreads] no courses, skipping fetch");
      return;
    }
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Loading State will not trigger cascading render
    setLoading(true);
    console.debug("[useRecentThreads] fetching for courses", {
      courseIds: courses.map((c) => c.id),
      perCourseLimit,
    });

    const sessionEpoch = getThreadWriteSessionEpoch();
    Promise.all(
      courses.map((course) =>
        Effect.runPromise(
          fetchThreadsFromApi(course.id, {
            sort: "new",
            limit: perCourseLimit,
          }),
        )
          .then((response) => {
            if (response?.threads?.length) {
              console.debug("[useRecentThreads] synced course", {
                courseId: course.id,
                threadCount: response.threads.length,
              });
              return syncThreadsToDb(db, course.id, response.threads as any[], {
                sessionEpoch,
              });
            }
            console.debug("[useRecentThreads] no threads for course", {
              courseId: course.id,
            });
          })
          .catch((err) => {
            if (isThreadAccessError(err)) {
              console.warn(
                "[useRecentThreads] Skipping inaccessible course:",
                course.id,
                err instanceof Error ? err.message : err,
              );
              return;
            }
            console.error(
              "[useRecentThreads] Failed to sync course:",
              course.id,
              err,
            );
          }),
      ),
    ).finally(() => {
      if (getThreadWriteSessionEpoch() === sessionEpoch) {
        refreshAndroidWidgets();
      }
      if (!cancelled) setLoading(false);
      console.debug("[useRecentThreads] all fetches complete", { cancelled });
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dedupe by course IDs so equivalent sets don't refetch
  }, [db, courseKey, perCourseLimit]);

  console.debug("[useRecentThreads] render", {
    courseCount: courses?.length,
    threadCount: (threads ?? []).length,
    loading,
  });

  return {
    threads: threads ?? [],
    loading,
  };
}
