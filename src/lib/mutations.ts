import { Duration, Effect, Schedule, type Schema } from "effect";
import { edXmlToPlaintext } from "@/src/lib/document/markdownToXml";
import { parseXml } from "@/src/lib/document/xmlParser";
import { type Draft, deleteDraft, saveDraft } from "@/src/lib/drafts";
import {
  buildEditCommentPayload,
  buildEditThreadPayload,
  buildPostCommentPayload,
  buildPostThreadPayload,
  type CommentTypeValue,
  ED_API_BASE_URL,
  EdApiClient,
  type EditCommentParams,
  type EditThreadParams,
  type PostCommentParams,
  type PostThreadParams,
  type ThreadType,
} from "@/src/lib/effect/edApiClient";
import {
  type DbError,
  type EdApiFailure,
  isNetworkError,
} from "@/src/lib/effect/errors";
import { ThreadStore } from "@/src/lib/effect/threadStore";
import type {
  CommentMutationResponse,
  EdComment,
  MutationComment,
  PostThreadResponse,
  PostThreadResponseThread,
  PutThreadResponse,
  ThreadDetail,
} from "@/src/lib/schema";
import { getCurrentUserSummary } from "@/src/lib/storage";
import { cacheParsedXml } from "@/src/lib/threadDetailStore";

export type {
  CommentTypeValue,
  EditCommentParams,
  EditThreadParams,
  PostCommentParams,
  PostThreadParams,
  ThreadType,
};
export {
  buildEditCommentPayload,
  buildEditThreadPayload,
  buildPostCommentPayload,
  buildPostThreadPayload,
  ED_API_BASE_URL,
  isNetworkError,
};

export type PostThreadResponseThreadT = Schema.Schema.Type<
  typeof PostThreadResponseThread
>;
export type MutationCommentT = Schema.Schema.Type<typeof MutationComment>;
export type EdCommentT = Schema.Schema.Type<typeof EdComment>;
export type ThreadDetailT = Schema.Schema.Type<typeof ThreadDetail>;

export const DEFAULT_NETWORK_RETRIES = 3;
export const DEFAULT_RETRY_BASE_DELAY_MS = 1000;

export interface NetworkRetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  onRetry?: (attempt: number, maxRetries: number, error: unknown) => void;
}

export type SubmitWithDraftFallbackResult<T> =
  | { status: "succeeded"; result: T }
  | { status: "returned_to_drafts"; error: unknown }
  | { status: "failed"; error: unknown };

export interface SubmitWithDraftFallbackOptions extends NetworkRetryOptions {
  draft: Draft;
  onNetworkFailure?: (error: unknown) => Promise<void> | void;
  saveDraftFn?: (draft: Draft) => void;
  deleteDraftFn?: (key: string) => void;
}

/**
 * Runs an Effect mutation with an Effect `Schedule` exponential backoff retry
 * policy on transient network failures. On success it deletes the draft; on
 * exhausted network failure it persists the draft and notifies the caller.
 */
export function submitWithDraftFallbackEffect<A, E, R>(
  operation: Effect.Effect<A, E, R>,
  options: SubmitWithDraftFallbackOptions,
): Effect.Effect<SubmitWithDraftFallbackResult<A>, never, R> {
  const maxRetries = options.maxRetries ?? DEFAULT_NETWORK_RETRIES;
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS;
  const saveFn = options.saveDraftFn ?? saveDraft;
  const deleteFn = options.deleteDraftFn ?? deleteDraft;

  return Effect.suspend(() => {
    let retryAttempt = 0;

    const trackedOperation = operation.pipe(
      Effect.tapError((error) =>
        Effect.sync(() => {
          if (isNetworkError(error) && retryAttempt < maxRetries) {
            retryAttempt += 1;
            options.onRetry?.(retryAttempt, maxRetries, error);
          }
        }),
      ),
    );

    const retried =
      maxRetries > 0
        ? trackedOperation.pipe(
            Effect.retry({
              schedule: Schedule.exponential(Duration.millis(baseDelayMs)),
              times: maxRetries,
              while: isNetworkError,
            }),
          )
        : trackedOperation;

    return retried.pipe(
      Effect.tap(() => Effect.sync(() => deleteFn(options.draft.key))),
      Effect.map(
        (result): SubmitWithDraftFallbackResult<A> => ({
          status: "succeeded",
          result,
        }),
      ),
      Effect.catch((error) =>
        Effect.gen(function* () {
          if (isNetworkError(error)) {
            saveFn({
              ...options.draft,
              updatedAt: Date.now(),
            });
            if (options.onNetworkFailure) {
              yield* Effect.promise(() =>
                Promise.resolve(options.onNetworkFailure?.(error)),
              );
            }
            return {
              status: "returned_to_drafts",
              error,
            } satisfies SubmitWithDraftFallbackResult<A>;
          }
          return {
            status: "failed",
            error,
          } satisfies SubmitWithDraftFallbackResult<A>;
        }),
      ),
    );
  });
}

export async function submitWithDraftFallback<T>(
  operation: () => Promise<T>,
  options: SubmitWithDraftFallbackOptions,
): Promise<SubmitWithDraftFallbackResult<T>> {
  return Effect.runPromise(
    submitWithDraftFallbackEffect(
      Effect.tryPromise({
        try: () => operation(),
        catch: (error) => error,
      }),
      options,
    ),
  );
}

// ---------------------------------------------------------------------------
// Effect API Calls (require EdApiClient)

export function postThread(
  courseId: number,
  params: PostThreadParams,
  options?: { apiKey?: string; baseUrl?: string },
): Effect.Effect<
  Schema.Schema.Type<typeof PostThreadResponse>,
  EdApiFailure,
  EdApiClient
> {
  return EdApiClient.use((api) => api.postThread(courseId, params, options));
}

export function editThread(
  threadId: number,
  params: EditThreadParams,
  options?: { apiKey?: string; baseUrl?: string },
): Effect.Effect<
  Schema.Schema.Type<typeof PutThreadResponse>,
  EdApiFailure,
  EdApiClient
> {
  return EdApiClient.use((api) => api.editThread(threadId, params, options));
}

export function postComment(
  threadId: number,
  params: PostCommentParams,
  options?: { apiKey?: string; baseUrl?: string },
): Effect.Effect<
  Schema.Schema.Type<typeof CommentMutationResponse>,
  EdApiFailure,
  EdApiClient
> {
  return EdApiClient.use((api) => api.postComment(threadId, params, options));
}

export function editComment(
  commentId: number,
  params: EditCommentParams,
  options?: { apiKey?: string; baseUrl?: string },
): Effect.Effect<
  Schema.Schema.Type<typeof CommentMutationResponse>,
  EdApiFailure,
  EdApiClient
> {
  return EdApiClient.use((api) => api.editComment(commentId, params, options));
}

// ---------------------------------------------------------------------------
// Pure Local State Merge Helpers

export function normalizeMutationComment(
  raw: MutationCommentT,
  courseId: number,
): EdCommentT {
  return {
    id: raw.id,
    user_id: raw.user_id,
    course_id: raw.course_id ?? courseId,
    thread_id: raw.thread_id,
    original_id: raw.original_id ?? null,
    parent_id: raw.parent_id ?? null,
    editor_id: raw.editor_id ?? null,
    number: raw.number ?? 0,
    type: raw.type,
    kind: raw.kind ?? "normal",
    content: raw.content,
    document: raw.document ?? edXmlToPlaintext(raw.content),
    flag_count: raw.flag_count ?? 0,
    vote_count: raw.vote_count ?? 0,
    is_endorsed: raw.is_endorsed ?? false,
    is_anonymous: raw.is_anonymous,
    is_private: raw.is_private,
    is_resolved: raw.is_resolved ?? false,
    created_by_bot_id: raw.created_by_bot_id ?? null,
    created_at: raw.created_at,
    updated_at: raw.updated_at ?? null,
    deleted_at: raw.deleted_at ?? null,
    anonymous_id: raw.anonymous_id ?? null,
    vote: raw.vote ?? null,
    comments: raw.comments ? [...raw.comments] : [],
  };
}

export function applyThreadEditToDetail(
  detail: ThreadDetailT,
  updated: PostThreadResponseThreadT,
): ThreadDetailT {
  return {
    ...detail,
    type: updated.type,
    title: updated.title,
    content: updated.content,
    document: updated.document ?? edXmlToPlaintext(updated.content),
    category: updated.category,
    subcategory: updated.subcategory ?? detail.subcategory,
    subsubcategory: updated.subsubcategory ?? detail.subsubcategory,
    is_pinned: updated.is_pinned,
    is_private: updated.is_private ?? detail.is_private,
    is_locked: updated.is_locked ?? detail.is_locked,
    is_anonymous: updated.is_anonymous,
    is_megathread: updated.is_megathread ?? detail.is_megathread,
    anonymous_comments: updated.anonymous_comments ?? detail.anonymous_comments,
    editor_id: updated.editor_id ?? detail.editor_id,
    updated_at: updated.updated_at ?? new Date().toISOString(),
  };
}

function insertReplyIntoTree(
  comments: readonly EdCommentT[],
  parentId: number,
  reply: EdCommentT,
): { list: EdCommentT[]; inserted: boolean } {
  let inserted = false;
  const list = comments.map((c) => {
    if (c.id === parentId) {
      inserted = true;
      const alreadyExists = c.comments.some((child) => child.id === reply.id);
      return alreadyExists ? c : { ...c, comments: [...c.comments, reply] };
    }
    if (c.comments.length > 0) {
      const sub = insertReplyIntoTree(c.comments, parentId, reply);
      if (sub.inserted) {
        inserted = true;
        return { ...c, comments: sub.list };
      }
    }
    return c;
  });
  return { list, inserted };
}

export function insertCommentIntoDetail(
  detail: ThreadDetailT,
  comment: EdCommentT,
): ThreadDetailT {
  if (comment.parent_id != null) {
    const inComments = insertReplyIntoTree(
      detail.comments,
      comment.parent_id,
      comment,
    );
    if (inComments.inserted) {
      return {
        ...detail,
        comments: inComments.list,
        reply_count: detail.reply_count + 1,
      };
    }
    const inAnswers = insertReplyIntoTree(
      detail.answers,
      comment.parent_id,
      comment,
    );
    if (inAnswers.inserted) {
      return {
        ...detail,
        answers: inAnswers.list,
        reply_count: detail.reply_count + 1,
      };
    }
  }

  if (comment.type === "answer") {
    const exists = detail.answers.some((a) => a.id === comment.id);
    return {
      ...detail,
      answers: exists ? detail.answers : [...detail.answers, comment],
      is_answered: true,
      reply_count: exists ? detail.reply_count : detail.reply_count + 1,
    };
  }

  const exists = detail.comments.some((c) => c.id === comment.id);
  return {
    ...detail,
    comments: exists ? detail.comments : [...detail.comments, comment],
    reply_count: exists ? detail.reply_count : detail.reply_count + 1,
  };
}

function updateCommentInTree(
  comments: readonly EdCommentT[],
  updated: EdCommentT,
): { list: EdCommentT[]; found: boolean } {
  let found = false;
  const list = comments.map((c) => {
    if (c.id === updated.id) {
      found = true;
      return {
        ...c,
        type: updated.type,
        content: updated.content,
        document: updated.document,
        is_anonymous: updated.is_anonymous,
        is_private: updated.is_private,
        editor_id: updated.editor_id,
        updated_at: updated.updated_at ?? new Date().toISOString(),
        comments: updated.comments.length > 0 ? updated.comments : c.comments,
      };
    }
    if (c.comments.length > 0) {
      const sub = updateCommentInTree(c.comments, updated);
      if (sub.found) {
        found = true;
        return { ...c, comments: sub.list };
      }
    }
    return c;
  });
  return { list, found };
}

export function applyCommentEditToDetail(
  detail: ThreadDetailT,
  updated: EdCommentT,
): ThreadDetailT {
  const topAnswerIdx = detail.answers.findIndex((a) => a.id === updated.id);
  if (topAnswerIdx !== -1 && updated.type === "comment") {
    const existing = detail.answers[topAnswerIdx];
    const merged: EdCommentT = {
      ...existing,
      ...updated,
      comments:
        updated.comments.length > 0 ? updated.comments : existing.comments,
    };
    return {
      ...detail,
      answers: detail.answers.filter((a) => a.id !== updated.id),
      comments: [...detail.comments, merged],
    };
  }

  const topCommentIdx = detail.comments.findIndex((c) => c.id === updated.id);
  if (topCommentIdx !== -1 && updated.type === "answer") {
    const existing = detail.comments[topCommentIdx];
    const merged: EdCommentT = {
      ...existing,
      ...updated,
      comments:
        updated.comments.length > 0 ? updated.comments : existing.comments,
    };
    return {
      ...detail,
      comments: detail.comments.filter((c) => c.id !== updated.id),
      answers: [...detail.answers, merged],
    };
  }

  const inComments = updateCommentInTree(detail.comments, updated);
  if (inComments.found) {
    return { ...detail, comments: inComments.list };
  }
  const inAnswers = updateCommentInTree(detail.answers, updated);
  if (inAnswers.found) {
    return { ...detail, answers: inAnswers.list };
  }
  return detail;
}

// ---------------------------------------------------------------------------
// Local SQLite & XML Cache Sync Programs (require ThreadStore)

export function syncCreatedThreadToDb(
  courseId: number,
  thread: PostThreadResponseThreadT,
): Effect.Effect<void, DbError, ThreadStore> {
  return ThreadStore.use((store) =>
    store.upsertCreatedThread(courseId, thread, getCurrentUserSummary()),
  );
}

export function syncEditedThreadToDb(
  thread: PostThreadResponseThreadT,
): Effect.Effect<void, DbError, ThreadStore> {
  return ThreadStore.use((store) => store.updateEditedThread(thread));
}

export function incrementThreadReplyCountInDb(
  threadId: number,
  isAnswer: boolean,
): Effect.Effect<void, DbError, ThreadStore> {
  return ThreadStore.use((store) =>
    store.incrementReplyCount(threadId, isAnswer),
  );
}

export function persistUpdatedThreadDetailCache(
  courseId: number,
  threadNumber: number,
  updatedDetail: ThreadDetailT,
  xmlUpdates: { key: string; content: string }[],
): Effect.Effect<void, DbError, ThreadStore> {
  return Effect.gen(function* () {
    const store = yield* ThreadStore;
    const cached = yield* store.getCachedThreadDetail(courseId, threadNumber, {
      touch: false,
    });
    const currentUser = getCurrentUserSummary();
    const existingUsers = cached ? [...cached.users] : [];
    if (currentUser && !existingUsers.some((u) => u.id === currentUser.id)) {
      existingUsers.push(currentUser);
    }

    yield* store.upsertThreadDetail(courseId, threadNumber, {
      thread: updatedDetail,
      users: existingUsers,
    });

    for (const update of xmlUpdates) {
      const ast = parseXml(update.content);
      if (ast) {
        cacheParsedXml(courseId, threadNumber, update.key, ast);
      }
    }
  });
}
