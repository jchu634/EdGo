import { and, asc, desc, eq, sql } from "drizzle-orm";
import { useLiveQuery } from "drizzle-orm/expo-sqlite/async";
import { type ThreadUser, threadsTable } from "@/src/db/schema";
import { getCachedThreadDetail } from "@/src/lib/storage";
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
          ),
        )
        .orderBy(...orderByClause)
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

  // Drop ghost threads the user never opened; keep previously-opened hidden
  // threads so they remain discoverable (rendered read-only), then apply the
  // final cap so the limit counts usable results rather than dropped ghosts.
  const results = (searchResults ?? [])
    .filter(
      (t) => !t.isHidden || getCachedThreadDetail(courseId, t.number) !== null,
    )
    .slice(0, 50);

  return {
    searchResults: results,
    queryError,
    updatedAt,
  };
}
