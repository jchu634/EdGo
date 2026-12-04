import { and, asc, desc, eq, exists, or, sql } from "drizzle-orm";
import { useLiveQuery } from "drizzle-orm/expo-sqlite/async";
import {
  type ThreadUser,
  threadDetailsTable,
  threadsTable,
} from "@/src/db/schema";
import { escapeLike } from "@/src/lib/utils";
import { useDb } from "@/src/providers/dbProvider";

const EMPTY_RESULTS: ThreadUser[] = [];

export function useSearchDbQuery(
  courseId: number,
  query: string,
  sort: string,
  enabled = true,
) {
  const db = useDb();

  const trimmed = enabled ? query.trim() : "";
  const isActive = enabled && trimmed.length > 0;

  const orderByClause =
    sort === "oldest"
      ? [desc(threadsTable.isPinned), asc(threadsTable.id)]
      : [desc(threadsTable.isPinned), desc(threadsTable.id)];

  const liveQuery = isActive
    ? db
        .select()
        .from(threadsTable)
        .where(
          and(
            eq(threadsTable.courseId, courseId),
            sql`${threadsTable.title} LIKE ${`%${escapeLike(trimmed)}%`} ESCAPE '\\'`,
            or(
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
            ),
          ),
        )
        .orderBy(...orderByClause)
        .limit(50)
    : db.select().from(threadsTable).where(sql`0 = 1`).limit(0);

  const {
    data: searchResults,
    error: queryError,
    updatedAt,
  } = useLiveQuery(liveQuery, [courseId, trimmed, sort, isActive]);

  if (!isActive) {
    return {
      searchResults: EMPTY_RESULTS,
      queryError: undefined,
      updatedAt: undefined,
    };
  }

  return {
    searchResults: searchResults ?? EMPTY_RESULTS,
    queryError,
    updatedAt,
  };
}
