import { eq, sql } from "drizzle-orm";
import { Effect, type Schema } from "effect";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";

import { type NewThread, threadsTable } from "@/src/db/schema";
import { type Draft, deleteDraft, saveDraft } from "@/src/lib/drafts";
import { edXmlToPlaintext, parseEdXmlToAst } from "@/src/lib/edDocument";
import {
  CommentMutationResponse,
  type EdComment,
  type MutationComment,
  PostThreadResponse,
  type PostThreadResponseThread,
  PutThreadResponse,
  type ThreadDetail,
} from "@/src/lib/schema";
import {
  cacheParsedXml,
  cacheThreadDetail,
  getApiKey,
  getCachedThreadDetail,
  getCurrentUserSummary,
} from "@/src/lib/storage";
import type { Db } from "@/src/providers/dbProvider";

export const ED_API_BASE_URL = "https://edstem.org/api";

// ---------------------------------------------------------------------------
// Types

export type ThreadType = "question" | "post" | "announcement";
export type CommentTypeValue = "comment" | "answer";

export interface PostThreadParams {
  type: ThreadType;
  title: string;
  category: string;
  subcategory: string;
  subsubcategory: string;
  content: string;
  is_pinned: boolean;
  is_private: boolean;
  is_anonymous: boolean;
  is_megathread: boolean;
  anonymous_comments: boolean;
}

export type EditThreadParams = Partial<PostThreadParams>;

export interface PostCommentParams {
  type: CommentTypeValue;
  content: string;
  is_anonymous: boolean;
  is_private: boolean;
  parent_id?: number | null;
}

export interface EditCommentParams {
  content: string;
  type?: CommentTypeValue;
  is_anonymous?: boolean;
  is_private?: boolean;
}

export type PostThreadResponseThreadT = Schema.Schema.Type<
  typeof PostThreadResponseThread
>;
export type MutationCommentT = Schema.Schema.Type<typeof MutationComment>;
export type EdCommentT = Schema.Schema.Type<typeof EdComment>;
export type ThreadDetailT = Schema.Schema.Type<typeof ThreadDetail>;

export class EdApiError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly isNetworkError: boolean;

  constructor(
    message: string,
    options?: { status?: number; code?: string; isNetworkError?: boolean },
  ) {
    super(message);
    this.name = "EdApiError";
    this.status = options?.status;
    this.code = options?.code;
    this.isNetworkError = Boolean(options?.isNetworkError);
  }
}

export const DEFAULT_NETWORK_RETRIES = 3;
export const DEFAULT_RETRY_BASE_DELAY_MS = 1000;

export function isNetworkError(err: unknown): boolean {
  if (err instanceof EdApiError) {
    return err.isNetworkError;
  }
  if (err && typeof err === "object") {
    const record = err as { isNetworkError?: unknown; cause?: unknown };
    if (record.isNetworkError === true) return true;
    if (record.cause && record.cause !== err && isNetworkError(record.cause)) {
      return true;
    }
  }
  if (err instanceof TypeError) {
    return true;
  }
  if (err instanceof Error) {
    return /network|timeout|timed out|failed to fetch|econnreset|enotfound|offline|socket/i.test(
      err.message,
    );
  }
  return false;
}

export interface NetworkRetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  onRetry?: (attempt: number, maxRetries: number, error: unknown) => void;
  sleep?: (ms: number) => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runWithNetworkRetry<T>(
  operation: () => Promise<T>,
  options?: NetworkRetryOptions,
): Promise<T> {
  const maxRetries = options?.maxRetries ?? DEFAULT_NETWORK_RETRIES;
  const baseDelayMs = options?.baseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS;
  const sleep = options?.sleep ?? defaultSleep;

  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err) {
      if (!isNetworkError(err) || attempt >= maxRetries) {
        throw err;
      }
      attempt += 1;
      options?.onRetry?.(attempt, maxRetries, err);
      const delayMs = baseDelayMs * 2 ** (attempt - 1);
      await sleep(delayMs);
    }
  }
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

export async function submitWithDraftFallback<T>(
  operation: () => Promise<T>,
  options: SubmitWithDraftFallbackOptions,
): Promise<SubmitWithDraftFallbackResult<T>> {
  const saveFn = options.saveDraftFn ?? saveDraft;
  const deleteFn = options.deleteDraftFn ?? deleteDraft;

  try {
    const result = await runWithNetworkRetry(operation, {
      maxRetries: options.maxRetries,
      baseDelayMs: options.baseDelayMs,
      onRetry: options.onRetry,
      sleep: options.sleep,
    });
    deleteFn(options.draft.key);
    return { status: "succeeded", result };
  } catch (error) {
    if (isNetworkError(error)) {
      saveFn({
        ...options.draft,
        updatedAt: Date.now(),
      });
      await options.onNetworkFailure?.(error);
      return { status: "returned_to_drafts", error };
    }
    return { status: "failed", error };
  }
}

// ---------------------------------------------------------------------------
// Payload Builders (pure, matching smartspot2/edapi API docs)

export function buildPostThreadPayload(params: PostThreadParams) {
  return {
    thread: {
      type: params.type,
      title: params.title,
      category: params.category,
      subcategory: params.subcategory,
      subsubcategory: params.subsubcategory,
      content: params.content,
      is_pinned: params.is_pinned,
      is_private: params.is_private,
      is_anonymous: params.is_anonymous,
      is_megathread: params.is_megathread,
      anonymous_comments: params.anonymous_comments,
    },
  };
}

export function buildEditThreadPayload(params: EditThreadParams) {
  const thread: Record<string, unknown> = {};
  if (params.type !== undefined) thread.type = params.type;
  if (params.title !== undefined) thread.title = params.title;
  if (params.category !== undefined) thread.category = params.category;
  if (params.subcategory !== undefined) thread.subcategory = params.subcategory;
  if (params.subsubcategory !== undefined)
    thread.subsubcategory = params.subsubcategory;
  if (params.content !== undefined) thread.content = params.content;
  if (params.is_pinned !== undefined) thread.is_pinned = params.is_pinned;
  if (params.is_private !== undefined) thread.is_private = params.is_private;
  if (params.is_anonymous !== undefined)
    thread.is_anonymous = params.is_anonymous;
  if (params.is_megathread !== undefined)
    thread.is_megathread = params.is_megathread;
  if (params.anonymous_comments !== undefined)
    thread.anonymous_comments = params.anonymous_comments;
  return { thread };
}

export function buildPostCommentPayload(params: PostCommentParams) {
  const comment: Record<string, unknown> = {
    type: params.parent_id != null ? "comment" : params.type,
    content: params.content,
    is_anonymous: params.is_anonymous,
    is_private: params.is_private,
  };
  if (params.parent_id != null) {
    comment.parent_id = params.parent_id;
  }
  return { comment };
}

export function buildEditCommentPayload(params: EditCommentParams) {
  const comment: Record<string, unknown> = {
    content: params.content,
  };
  if (params.type !== undefined) comment.type = params.type;
  if (params.is_anonymous !== undefined)
    comment.is_anonymous = params.is_anonymous;
  if (params.is_private !== undefined) comment.is_private = params.is_private;
  return { comment };
}

// ---------------------------------------------------------------------------
// Internal HTTP Helpers

function resolveApiKey(explicitApiKey?: string) {
  if (explicitApiKey) return Effect.succeed(explicitApiKey);
  return Effect.tryPromise({
    try: () => getApiKey(),
    catch: (error) =>
      new EdApiError(`Failed to read API key: ${String(error)}`),
  }).pipe(
    Effect.flatMap((key) =>
      key
        ? Effect.succeed(key)
        : Effect.fail(new EdApiError("Missing API Key")),
    ),
  );
}

function parseErrorResponse(
  response: HttpClientResponse.HttpClientResponse,
  fallbackMessage: string,
): Effect.Effect<never, EdApiError> {
  return Effect.gen(function* () {
    const rawText = yield* response.text.pipe(
      Effect.catch(() => Effect.succeed("")),
    );
    let message = `${fallbackMessage} (HTTP ${response.status})`;
    let code: string | undefined;

    if (rawText) {
      try {
        const parsed = JSON.parse(rawText) as Record<string, unknown>;
        if (typeof parsed.message === "string" && parsed.message.trim()) {
          message = parsed.message.trim();
        } else if (typeof parsed.error === "string" && parsed.error.trim()) {
          message = parsed.error.trim();
        }
        if (typeof parsed.code === "string") {
          code = parsed.code;
        }
      } catch {
        if (rawText.trim().length > 0 && rawText.trim().length < 200) {
          message = rawText.trim();
        }
      }
    }

    const transientNetworkStatus =
      response.status === 408 ||
      response.status === 502 ||
      response.status === 503 ||
      response.status === 504;

    return yield* Effect.fail(
      new EdApiError(message, {
        status: response.status,
        code,
        isNetworkError: transientNetworkStatus,
      }),
    );
  });
}

// ---------------------------------------------------------------------------
// Effect API Calls (testable with custom HttpClient layer)

export function postThreadEffect(
  courseId: number,
  params: PostThreadParams,
  options?: { apiKey?: string; baseUrl?: string },
) {
  return Effect.gen(function* () {
    const apiKey = yield* resolveApiKey(options?.apiKey);
    const client = yield* HttpClient.HttpClient;
    const baseUrl = options?.baseUrl ?? ED_API_BASE_URL;

    const request = HttpClientRequest.post(
      `${baseUrl}/courses/${courseId}/threads`,
    ).pipe(
      HttpClientRequest.bearerToken(apiKey),
      HttpClientRequest.acceptJson,
      HttpClientRequest.bodyJsonUnsafe(buildPostThreadPayload(params)),
    );

    const response = yield* client.execute(request).pipe(
      Effect.mapError(
        (err) =>
          new EdApiError(`Network error posting thread: ${String(err)}`, {
            isNetworkError: true,
          }),
      ),
    );

    if (response.status < 200 || response.status >= 300) {
      return yield* parseErrorResponse(response, "Failed to create thread");
    }

    return yield* HttpClientResponse.schemaBodyJson(PostThreadResponse)(
      response,
    ).pipe(
      Effect.mapError(
        (err) =>
          new EdApiError(`Unexpected response creating thread: ${String(err)}`),
      ),
    );
  });
}

export function editThreadEffect(
  threadId: number,
  params: EditThreadParams,
  options?: { apiKey?: string; baseUrl?: string },
) {
  return Effect.gen(function* () {
    const apiKey = yield* resolveApiKey(options?.apiKey);
    const client = yield* HttpClient.HttpClient;
    const baseUrl = options?.baseUrl ?? ED_API_BASE_URL;

    const request = HttpClientRequest.put(
      `${baseUrl}/threads/${threadId}`,
    ).pipe(
      HttpClientRequest.bearerToken(apiKey),
      HttpClientRequest.acceptJson,
      HttpClientRequest.bodyJsonUnsafe(buildEditThreadPayload(params)),
    );

    const response = yield* client.execute(request).pipe(
      Effect.mapError(
        (err) =>
          new EdApiError(`Network error editing thread: ${String(err)}`, {
            isNetworkError: true,
          }),
      ),
    );

    if (response.status < 200 || response.status >= 300) {
      return yield* parseErrorResponse(
        response,
        "Failed to save thread changes",
      );
    }

    return yield* HttpClientResponse.schemaBodyJson(PutThreadResponse)(
      response,
    ).pipe(
      Effect.mapError(
        (err) =>
          new EdApiError(`Unexpected response editing thread: ${String(err)}`),
      ),
    );
  });
}

export function postCommentEffect(
  threadId: number,
  params: PostCommentParams,
  options?: { apiKey?: string; baseUrl?: string },
): Effect.Effect<
  Schema.Schema.Type<typeof CommentMutationResponse>,
  EdApiError,
  HttpClient.HttpClient
> {
  const program = Effect.gen(function* () {
    const apiKey = yield* resolveApiKey(options?.apiKey);
    const client = yield* HttpClient.HttpClient;
    const baseUrl = options?.baseUrl ?? ED_API_BASE_URL;

    const request = HttpClientRequest.post(
      `${baseUrl}/threads/${threadId}/comments`,
    ).pipe(
      HttpClientRequest.bearerToken(apiKey),
      HttpClientRequest.acceptJson,
      HttpClientRequest.bodyJsonUnsafe(buildPostCommentPayload(params)),
    );

    const response = yield* client.execute(request).pipe(
      Effect.mapError(
        (err) =>
          new EdApiError(`Network error posting comment: ${String(err)}`, {
            isNetworkError: true,
          }),
      ),
    );

    if (response.status < 200 || response.status >= 300) {
      return yield* parseErrorResponse(response, "Failed to post comment");
    }

    return yield* HttpClientResponse.schemaBodyJson(CommentMutationResponse)(
      response,
    ).pipe(
      Effect.mapError(
        (err) =>
          new EdApiError(`Unexpected response posting comment: ${String(err)}`),
      ),
    );
  });
  return program as Effect.Effect<
    Schema.Schema.Type<typeof CommentMutationResponse>,
    EdApiError,
    HttpClient.HttpClient
  >;
}

export function editCommentEffect(
  commentId: number,
  params: EditCommentParams,
  options?: { apiKey?: string; baseUrl?: string },
): Effect.Effect<
  Schema.Schema.Type<typeof CommentMutationResponse>,
  EdApiError,
  HttpClient.HttpClient
> {
  const program = Effect.gen(function* () {
    const apiKey = yield* resolveApiKey(options?.apiKey);
    const client = yield* HttpClient.HttpClient;
    const baseUrl = options?.baseUrl ?? ED_API_BASE_URL;

    const request = HttpClientRequest.put(
      `${baseUrl}/comments/${commentId}`,
    ).pipe(
      HttpClientRequest.bearerToken(apiKey),
      HttpClientRequest.acceptJson,
      HttpClientRequest.bodyJsonUnsafe(buildEditCommentPayload(params)),
    );

    const response = yield* client.execute(request).pipe(
      Effect.mapError(
        (err) =>
          new EdApiError(`Network error editing comment: ${String(err)}`, {
            isNetworkError: true,
          }),
      ),
    );

    if (response.status < 200 || response.status >= 300) {
      return yield* parseErrorResponse(
        response,
        "Failed to save comment changes",
      );
    }

    return yield* HttpClientResponse.schemaBodyJson(CommentMutationResponse)(
      response,
    ).pipe(
      Effect.mapError(
        (err) =>
          new EdApiError(`Unexpected response editing comment: ${String(err)}`),
      ),
    );
  });
  return program as Effect.Effect<
    Schema.Schema.Type<typeof CommentMutationResponse>,
    EdApiError,
    HttpClient.HttpClient
  >;
}

// Convenience wrappers with FetchHttpClient provided

export function postThread(courseId: number, params: PostThreadParams) {
  return postThreadEffect(courseId, params).pipe(
    Effect.provide(FetchHttpClient.layer),
  );
}

export function editThread(threadId: number, params: EditThreadParams) {
  return editThreadEffect(threadId, params).pipe(
    Effect.provide(FetchHttpClient.layer),
  );
}

export function postComment(threadId: number, params: PostCommentParams) {
  return postCommentEffect(threadId, params).pipe(
    Effect.provide(FetchHttpClient.layer),
  );
}

export function editComment(commentId: number, params: EditCommentParams) {
  return editCommentEffect(commentId, params).pipe(
    Effect.provide(FetchHttpClient.layer),
  );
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
  // Handle top-level comment <-> answer type switch cleanly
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
// Local SQLite & MMKV Cache Sync Helpers

export async function syncCreatedThreadToDb(
  db: Db,
  courseId: number,
  thread: PostThreadResponseThreadT,
): Promise<void> {
  const currentUser = getCurrentUserSummary();
  const row: NewThread = {
    id: thread.id,
    courseId,
    title: thread.title,
    number: thread.number,
    userId: thread.user_id,
    type: thread.type,
    content: thread.content,
    document: thread.document ?? edXmlToPlaintext(thread.content),
    category: thread.category,
    subcategory: thread.subcategory ?? "",
    subsubcategory: thread.subsubcategory ?? "",
    starCount: thread.star_count ?? 0,
    viewCount: thread.view_count ?? 0,
    voteCount: thread.vote_count ?? 0,
    replyCount: thread.reply_count ?? 0,
    isPinned: thread.is_pinned,
    isAnswered: thread.is_answered ?? false,
    isStudentAnswered: thread.is_student_answered ?? false,
    isStaffAnswered: thread.is_staff_answered ?? false,
    isAnonymous: thread.is_anonymous,
    isStarred: thread.is_starred ?? false,
    isVoted: (thread.vote ?? 0) === 1,
    isSeen: true,
    isHidden: false,
    user: thread.user ?? (thread.is_anonymous ? null : currentUser),
    createdAt: thread.created_at,
    updatedAt: thread.updated_at ?? null,
  };

  await db
    .insert(threadsTable)
    .values(row)
    .onConflictDoUpdate({
      target: threadsTable.id,
      set: {
        title: sql`excluded.title`,
        type: sql`excluded.type`,
        content: sql`excluded.content`,
        document: sql`excluded.document`,
        category: sql`excluded.category`,
        subcategory: sql`excluded.subcategory`,
        subsubcategory: sql`excluded.subsubcategory`,
        isPinned: sql`excluded.is_pinned`,
        isAnonymous: sql`excluded.is_anonymous`,
        updatedAt: sql`excluded.updated_at`,
        isHidden: sql`excluded.is_hidden`,
      },
    });
}

export async function syncEditedThreadToDb(
  db: Db,
  thread: PostThreadResponseThreadT,
): Promise<void> {
  await db
    .update(threadsTable)
    .set({
      title: thread.title,
      type: thread.type,
      content: thread.content,
      document: thread.document ?? edXmlToPlaintext(thread.content),
      category: thread.category,
      subcategory: thread.subcategory ?? "",
      subsubcategory: thread.subsubcategory ?? "",
      isPinned: thread.is_pinned,
      isAnonymous: thread.is_anonymous,
      updatedAt: thread.updated_at ?? new Date().toISOString(),
    })
    .where(eq(threadsTable.id, thread.id));
}

export async function incrementThreadReplyCountInDb(
  db: Db,
  threadId: number,
  isAnswer: boolean,
): Promise<void> {
  await db
    .update(threadsTable)
    .set({
      replyCount: sql`${threadsTable.replyCount} + 1`,
      ...(isAnswer ? { isAnswered: true } : {}),
    })
    .where(eq(threadsTable.id, threadId));
}

export function persistUpdatedThreadDetailCache(
  courseId: number,
  threadNumber: number,
  updatedDetail: ThreadDetailT,
  xmlUpdates: { key: string; content: string }[],
): void {
  const cached = getCachedThreadDetail(courseId, threadNumber);
  const currentUser = getCurrentUserSummary();
  const existingUsers = cached ? [...cached.users] : [];
  if (currentUser && !existingUsers.some((u) => u.id === currentUser.id)) {
    existingUsers.push(currentUser);
  }

  cacheThreadDetail(courseId, threadNumber, {
    thread: updatedDetail,
    users: existingUsers,
  });

  for (const update of xmlUpdates) {
    const ast = parseEdXmlToAst(update.content);
    if (ast) {
      cacheParsedXml(courseId, threadNumber, update.key, ast);
    }
  }
}
