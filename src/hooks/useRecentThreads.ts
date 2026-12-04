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
    const courseIds = courseKey
      ? courseKey.split(",").map((id) => Number(id))
      : [];
    if (courseIds.length === 0) {
      return;
    }
    let cancelled = false;
    setLoading(true);

    const sessionEpoch = getThreadWriteSessionEpoch();
    Promise.all(
      courseIds.map((courseId) =>
        Effect.runPromise(
          fetchThreadsFromApi(courseId, {
            sort: "new",
            limit: perCourseLimit,
          }),
        )
          .then((response) => {
            if (response?.threads?.length) {
              return syncThreadsToDb(db, courseId, response.threads, {
                sessionEpoch,
              });
            }
          })
          .catch((err) => {
            if (isThreadAccessError(err)) {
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
    ).finally(() => {
      if (getThreadWriteSessionEpoch() === sessionEpoch) {
        refreshAndroidWidgets();
      }
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [db, courseKey, perCourseLimit]);

  return {
    threads: threads ?? [],
    loading,
  };
}
