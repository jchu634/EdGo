import {
  index,
  int,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const threadsTable = sqliteTable(
  "threads",
  {
    id: int("id").primaryKey(),
    courseId: int("course_id").notNull(),
    title: text("title").notNull(),
    number: int("number").notNull(),
    userId: int("user_id").notNull(),
    type: text("type").notNull(),
    content: text("content").notNull(),
    document: text("document").default("").notNull(),
    category: text("category").default("").notNull(),
    subcategory: text("subcategory").default("").notNull(),
    subsubcategory: text("subsubcategory").default("").notNull(),
    starCount: integer("star_count").default(0).notNull(),
    viewCount: integer("view_count").default(0).notNull(),
    voteCount: integer("vote_count").default(0).notNull(),
    replyCount: integer("reply_count").default(0).notNull(),
    isPinned: integer("is_pinned", { mode: "boolean" })
      .default(false)
      .notNull(),
    isAnswered: integer("is_answered", { mode: "boolean" })
      .default(false)
      .notNull(),
    isStudentAnswered: integer("is_student_answered", { mode: "boolean" })
      .default(false)
      .notNull(),
    isStaffAnswered: integer("is_staff_answered", { mode: "boolean" })
      .default(false)
      .notNull(),
    isAnonymous: integer("is_anonymous", { mode: "boolean" })
      .default(false)
      .notNull(),
    isStarred: integer("is_starred", { mode: "boolean" })
      .default(false)
      .notNull(),
    isVoted: integer("is_voted", { mode: "boolean" }).default(false).notNull(),
    isSeen: integer("is_seen", { mode: "boolean" }).default(false).notNull(),
    readStateVersion: integer("read_state_version").default(0).notNull(),
    isHidden: integer("is_hidden", { mode: "boolean" })
      .default(false)
      .notNull(),
    user: text("user", { mode: "json" }).$type<{
      id: number;
      name: string;
      avatar: string | null;
    } | null>(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at"),
  },
  (table) => [
    index("threads_course_id_idx").on(table.courseId),
    index("threads_course_pinned_id_idx").on(
      table.courseId,
      table.isPinned,
      table.id,
    ),
    index("threads_course_number_idx").on(table.courseId, table.number),
    index("threads_course_category_idx").on(table.courseId, table.category),
    index("threads_hidden_activity_idx").on(
      table.isHidden,
      table.updatedAt,
      table.createdAt,
    ),
  ],
);

export const threadDetailsTable = sqliteTable(
  "thread_details",
  {
    threadId: int("thread_id").primaryKey(),
    courseId: int("course_id").notNull(),
    threadNumber: int("thread_number").notNull(),
    detailJson: text("detail_json").notNull(),
    usersJson: text("users_json").notNull(),
    cachedAt: integer("cached_at").notNull(),
    lastAccessedAt: integer("last_accessed_at").notNull(),
  },
  (table) => [
    uniqueIndex("thread_details_course_number_uidx").on(
      table.courseId,
      table.threadNumber,
    ),
    index("thread_details_lru_idx").on(table.lastAccessedAt),
  ],
);

export const readStateClockTable = sqliteTable("read_state_clock", {
  id: int("id").primaryKey(),
  version: integer("version").default(0).notNull(),
});

export type ThreadUser = typeof threadsTable.$inferSelect;
export type NewThread = typeof threadsTable.$inferInsert;
export type ThreadDetailRow = typeof threadDetailsTable.$inferSelect;
export type NewThreadDetailRow = typeof threadDetailsTable.$inferInsert;
