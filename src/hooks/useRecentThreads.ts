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
      return;
    }
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Loading State will not trigger cascading render
    setLoading(true);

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
              return syncThreadsToDb(db, course.id, response.threads as any[], {
                sessionEpoch,
              });
            }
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
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dedupe by course IDs so equivalent sets don't refetch
  }, [db, courseKey, perCourseLimit]);

  return {
    threads: threads ?? [],
    loading,
  };
}
