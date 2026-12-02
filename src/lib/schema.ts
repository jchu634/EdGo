import { Schema } from "effect";

const _baseUser = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
  avatar: Schema.NullOr(Schema.String),
  // course_role: Schema.Literal("admin", "student"),
});

const userSettings = Schema.Struct({
  accessible: Schema.Boolean,

  tz: Schema.String,
  theme: Schema.Literals(["os", "light", "highContrast", "dark"]),

  digest_interval: Schema.NullOr(Schema.String),
  discuss_feed_style: Schema.String, // TODO: Literals
  locale: Schema.String,
  character_key_shortcuts_disabled: Schema.Boolean,
  set_tz_automatically: Schema.Boolean,
  reply_via_email: Schema.Boolean,
  email_announcements: Schema.Boolean,
  email_watched_threads: Schema.Boolean,
  email_thread_replies: Schema.Boolean,
  email_comment_replies: Schema.Boolean,
  email_mentions: Schema.Boolean,
  mention_direct_message_digest_interval: Schema.String, // TODO: Literals
  channel_digest_interval: Schema.String, // TODO: Literals
  allow_password_login: Schema.Boolean,
  desktop_notifications_enabled: Schema.Boolean,
  desktop_notifications_scopes: Schema.Struct({
    announcement: Schema.Boolean,
    thread: Schema.Boolean,
    direct_reply: Schema.Boolean,
    mention: Schema.Boolean,
    chat: Schema.Boolean,
    watch: Schema.Boolean,
  }),
  snooze_end: Schema.String,
  lexical_access: Schema.NullOr(Schema.String),
  lexical_access_desktop: Schema.NullOr(Schema.String),
  lexical_access_mobile: Schema.NullOr(Schema.String),
  lexical_table: Schema.Boolean,
  deactivated: Schema.Boolean,
});

export const CourseCategory = Schema.Struct({
  name: Schema.String,
  subcategories: Schema.optional(Schema.NullOr(Schema.Array(Schema.Unknown))),
  thread_template: Schema.optional(Schema.NullOr(Schema.String)),
});

export interface NormalizedCategory {
  name: string;
  subcategories: NormalizedCategory[];
  threadTemplate: string | null;
}

function normalizeCategoryList(raw: unknown): NormalizedCategory[] {
  if (!Array.isArray(raw)) return [];
  const result: NormalizedCategory[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      if (item.trim().length > 0) {
        result.push({ name: item, subcategories: [], threadTemplate: null });
      }
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      if (typeof obj.name === "string" && obj.name.trim().length > 0) {
        result.push({
          name: obj.name,
          subcategories: normalizeCategoryList(obj.subcategories),
          threadTemplate:
            typeof obj.thread_template === "string"
              ? obj.thread_template
              : null,
        });
      }
    }
  }
  return result;
}

export function getNormalizedCourseCategories(
  course: Schema.Schema.Type<typeof Course> | null | undefined,
): NormalizedCategory[] {
  if (!course) return [];
  const discussion = course.settings.discussion;
  if (
    Array.isArray(discussion.categories_new) &&
    discussion.categories_new.length > 0
  ) {
    return normalizeCategoryList(discussion.categories_new);
  }
  return normalizeCategoryList(discussion.categories);
}

export const UserResponseUser = Schema.Struct({
  ..._baseUser.fields,
  email: Schema.String,
  username: Schema.NullOr(Schema.String),
  settings: userSettings,
});

export const Course = Schema.Struct({
  id: Schema.Number,
  code: Schema.String,
  name: Schema.String,
  year: Schema.String,
  session: Schema.String,
  status: Schema.Literals(["active", "archived"]),
  settings: Schema.Struct({
    discussion: Schema.Struct({
      sortable_feed: Schema.Boolean,
      // default_feed_sort_order: Schema.NullOr(Schema.String),
      thread_numbers: Schema.Boolean,
      readonly: Schema.Boolean,
      categories: Schema.NullOr(Schema.Array(CourseCategory)),
      categories_new: Schema.optional(
        Schema.NullOr(Schema.Array(Schema.Unknown)),
      ),
      private: Schema.optional(Schema.NullOr(Schema.Boolean)),
      private_threads_only: Schema.optional(Schema.NullOr(Schema.Boolean)),
      anonymous: Schema.optional(Schema.NullOr(Schema.Boolean)),
      anonymous_comments: Schema.optional(Schema.NullOr(Schema.Boolean)),
      anonymous_comments_override: Schema.optional(
        Schema.NullOr(Schema.Boolean),
      ),
      category_unselected: Schema.optional(Schema.NullOr(Schema.Boolean)),
    }),
    theme: Schema.Struct({
      logo: Schema.String,
      background: Schema.String,
      foreground: Schema.String,
    }),
    role_labels: Schema.Struct({
      student: Schema.String,
      mentor: Schema.String,
      tutor: Schema.String,
      staff: Schema.String,
      admin: Schema.String,
    }),
  }),
});

const edCommentFields = {
  id: Schema.Number,
  user_id: Schema.Number,
  course_id: Schema.Number,
  thread_id: Schema.Number,
  original_id: Schema.NullOr(Schema.Number),
  parent_id: Schema.NullOr(Schema.Number),
  editor_id: Schema.NullOr(Schema.Number),
  number: Schema.Number,
  type: Schema.Literals(["comment", "answer"]),
  kind: Schema.String,
  content: Schema.String,
  document: Schema.String,
  flag_count: Schema.Number,
  vote_count: Schema.Number,
  is_endorsed: Schema.Boolean,
  is_anonymous: Schema.Boolean,
  is_private: Schema.Boolean,
  is_resolved: Schema.Boolean,
  created_by_bot_id: Schema.NullOr(Schema.Number),
  created_at: Schema.String,
  updated_at: Schema.NullOr(Schema.String),
  deleted_at: Schema.NullOr(Schema.String),
  anonymous_id: Schema.NullOr(Schema.Number),
  vote: Schema.NullOr(Schema.Number),
};

interface EdComment extends Schema.Struct.Type<typeof edCommentFields> {
  readonly comments: readonly EdComment[];
}

// eslint-disable-next-line @typescript-eslint/no-redeclare
const EdComment = Schema.Struct({
  ...edCommentFields,
  comments: Schema.Array(
    Schema.suspend((): Schema.Schema<EdComment> => EdComment),
  ),
});

export { EdComment };

const Thread = Schema.Struct({
  id: Schema.Number,
  user_id: Schema.Number, // User ID = 0 is anonymous
  number: Schema.Number,
  type: Schema.String,
  title: Schema.String,
  content: Schema.String,
  document: Schema.String,
  /*
    No Category/Subcategory is returned as empty string
  */
  category: Schema.String,
  subcategory: Schema.String,
  subsubcategory: Schema.String,

  star_count: Schema.Number,
  view_count: Schema.Number,
  unique_view_count: Schema.Number,
  vote_count: Schema.Number,
  reply_count: Schema.Number,

  is_pinned: Schema.Boolean,
  is_answered: Schema.Boolean,
  is_student_answered: Schema.Boolean,
  is_staff_answered: Schema.Boolean,
  is_endorsed: Schema.optional(Schema.Boolean),
  is_anonymous: Schema.Boolean,
  is_private: Schema.optional(Schema.NullOr(Schema.Boolean)),
  is_locked: Schema.optional(Schema.NullOr(Schema.Boolean)),
  is_megathread: Schema.optional(Schema.NullOr(Schema.Boolean)),
  anonymous_comments: Schema.optional(Schema.NullOr(Schema.Boolean)),
  editor_id: Schema.optional(Schema.NullOr(Schema.Number)),
  created_at: Schema.String,
  updated_at: Schema.NullOr(Schema.String),
  is_starred: Schema.Boolean,
  vote: Schema.NullOr(Schema.Number),
  is_seen: Schema.Boolean,
});

export const ThreadUser = Schema.Struct({
  ...Thread.fields,
  user: Schema.NullOr(_baseUser),
});

export const ThreadDetail = Schema.Struct({
  ...Thread.fields,
  comments: Schema.Array(EdComment),
  answers: Schema.Array(EdComment),
});

export const RoleName = Schema.Literals([
  "student",
  "mentor",
  "tutor",
  "staff",
  "admin",
]);
export type CourseRoleName = Schema.Schema.Type<typeof RoleName>;

const Role = Schema.Struct({
  user_id: Schema.Number,
  course_id: Schema.Number,
  role: RoleName,
});

// Mutation response schemas

export const PostThreadResponseThread = Schema.Struct({
  id: Schema.Number,
  user_id: Schema.Number,
  course_id: Schema.optional(Schema.Number),
  number: Schema.Number,
  type: Schema.String,
  title: Schema.String,
  content: Schema.String,
  document: Schema.optional(Schema.String),
  category: Schema.String,
  subcategory: Schema.optional(Schema.String),
  subsubcategory: Schema.optional(Schema.String),
  star_count: Schema.optional(Schema.Number),
  view_count: Schema.optional(Schema.Number),
  unique_view_count: Schema.optional(Schema.Number),
  vote_count: Schema.optional(Schema.Number),
  reply_count: Schema.optional(Schema.Number),
  is_pinned: Schema.Boolean,
  is_private: Schema.optional(Schema.Boolean),
  is_locked: Schema.optional(Schema.Boolean),
  is_answered: Schema.optional(Schema.Boolean),
  is_student_answered: Schema.optional(Schema.Boolean),
  is_staff_answered: Schema.optional(Schema.Boolean),
  is_endorsed: Schema.optional(Schema.Boolean),
  is_anonymous: Schema.Boolean,
  is_megathread: Schema.optional(Schema.Boolean),
  anonymous_comments: Schema.optional(Schema.Boolean),
  editor_id: Schema.optional(Schema.NullOr(Schema.Number)),
  created_at: Schema.String,
  updated_at: Schema.optional(Schema.NullOr(Schema.String)),
  is_starred: Schema.optional(Schema.Boolean),
  vote: Schema.optional(Schema.NullOr(Schema.Number)),
  is_seen: Schema.optional(Schema.Boolean),
  user: Schema.optional(Schema.NullOr(_baseUser)),
});

export const PostThreadResponse = Schema.Struct({
  status: Schema.optional(Schema.String),
  thread: PostThreadResponseThread,
});

export const PutThreadResponse = Schema.Struct({
  status: Schema.optional(Schema.String),
  thread: PostThreadResponseThread,
});

export const MutationComment = Schema.Struct({
  id: Schema.Number,
  user_id: Schema.Number,
  course_id: Schema.optional(Schema.Number),
  thread_id: Schema.Number,
  original_id: Schema.optional(Schema.NullOr(Schema.Number)),
  parent_id: Schema.optional(Schema.NullOr(Schema.Number)),
  editor_id: Schema.optional(Schema.NullOr(Schema.Number)),
  number: Schema.optional(Schema.Number),
  type: Schema.Literals(["comment", "answer"]),
  kind: Schema.optional(Schema.String),
  content: Schema.String,
  document: Schema.optional(Schema.String),
  flag_count: Schema.optional(Schema.Number),
  vote_count: Schema.optional(Schema.Number),
  is_endorsed: Schema.optional(Schema.Boolean),
  is_anonymous: Schema.Boolean,
  is_private: Schema.Boolean,
  is_resolved: Schema.optional(Schema.Boolean),
  created_by_bot_id: Schema.optional(Schema.NullOr(Schema.Number)),
  created_at: Schema.String,
  updated_at: Schema.optional(Schema.NullOr(Schema.String)),
  deleted_at: Schema.optional(Schema.NullOr(Schema.String)),
  anonymous_id: Schema.optional(Schema.NullOr(Schema.Number)),
  vote: Schema.optional(Schema.NullOr(Schema.Number)),
  comments: Schema.optional(Schema.Array(EdComment)),
});

export const CommentMutationResponse = Schema.Struct({
  status: Schema.optional(Schema.String),
  comment: MutationComment,
});

// API Responses Schemas
export const UserResponse = Schema.Struct({
  courses: Schema.Array(
    Schema.Struct({
      course: Course,
      role: Role,
      last_active: Schema.String,
    }),
  ),
  push_key: Schema.String,
  user: UserResponseUser,
});

export const ThreadResponse = Schema.Struct({
  threads: Schema.Array(ThreadUser),
  users: Schema.Array(_baseUser),
});

export const ThreadDetailResponse = Schema.Struct({
  thread: ThreadDetail,
  users: Schema.Array(_baseUser),
});

export const RegionResponse = Schema.Struct({
  country_code: Schema.String,
  default_region: Schema.String,
});
