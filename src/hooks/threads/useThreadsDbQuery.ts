import { and, desc, eq, exists, or, sql } from "drizzle-orm";
import { useLiveQuery } from "drizzle-orm/expo-sqlite/async";
import { threadDetailsTable, threadsTable } from "@/src/db/schema";
import { useDb } from "@/src/providers/dbProvider";

export function useThreadsDbQuery(courseId: number, category?: string) {
  const db = useDb();

  // Drop ghost threads the user never opened; keep previously-opened hidden
  // threads discoverable (rendered read-only) via a SQL EXISTS probe on
  // thread_details instead of per-row MMKV JSON parsing.
  const visibilityCondition = or(
    eq(threadsTable.isHidden, false),
    exists(
      db
        .select({ one: sql`1` })
        .from(threadDetailsTable)
        .where(
          and(
            eq(threadDetailsTable.courseId, threadsTable.courseId),
            eq(threadDetailsTable.threadNumber, threadsTable.number),
          ),
        ),
    ),
  );

  const conditions = [eq(threadsTable.courseId, courseId), visibilityCondition];
  if (category) conditions.push(eq(threadsTable.category, category));

  const {
    data: threads,
    error: queryError,
    updatedAt,
  } = useLiveQuery(
    db
      .select()
      .from(threadsTable)
      .where(and(...conditions))
      .orderBy(desc(threadsTable.isPinned), desc(threadsTable.id)),
    [courseId, category],
  );

  const allThreads = threads ?? [];
  const pinnedThreads = allThreads.filter((t) => t.isPinned);
  const regularThreads = allThreads.filter((t) => !t.isPinned);

  return {
    threads: allThreads,
    pinnedThreads,
    regularThreads,
    queryError,
    updatedAt,
  };
}
