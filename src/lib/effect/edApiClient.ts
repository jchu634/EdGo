import { Context, Duration, Effect, Layer, Schedule, Schema } from "effect";
import {
  HttpClient,
  HttpClientRequest,
  type HttpClientResponse,
} from "effect/http";
import {
  AccessError,
  ApiHttpError,
  AuthError,
  DecodeError,
  type EdApiFailure,
  isRetryableApiError,
  NetworkError,
} from "@/src/lib/effect/errors";
import { SessionService } from "@/src/lib/effect/session";
import {
  CommentMutationResponse,
  PostThreadResponse,
  PutThreadResponse,
  RegionResponse,
  ThreadDetailResponse,
  ThreadResponse,
  UserResponse,
} from "@/src/lib/schema";

export const ED_API_BASE_URL = "https://edstem.org/api";
export const DEFAULT_THREAD_PAGE_SIZE = 100;
export const DEFAULT_ACTION_MAX_RETRIES = 5;

// ---------------------------------------------------------------------------
// Mutation Parameter Types & Payload Builders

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

export interface CodeRunSubmitPayload {
  snippet: {
    type: "code";
    run_command: string;
    build_command?: string;
    files: Record<string, string>;
    dump_files: boolean;
  };
}

const CodeRunReceiptResponse = Schema.Struct({
  ticket: Schema.String,
});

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
// Request Options & Service Shape

export type HttpMethod = "get" | "post" | "put";

export interface RequestOptions {
  readonly apiKey?: string;
  readonly requireAuth?: boolean;
  readonly baseUrl?: string;
  readonly body?: unknown;
  readonly expectedKey?: string;
  readonly fallbackErrorMessage?: string;
  readonly networkActionLabel?: string;
  readonly decodeActionLabel?: string;
}

export interface EdApiClientShape {
  readonly requestJson: <
    S extends Schema.Top & { readonly DecodingServices: never },
  >(
    method: HttpMethod,
    path: string,
    schema: S,
    options?: RequestOptions,
  ) => Effect.Effect<S["Type"], EdApiFailure>;

  readonly requestNoContent: (
    method: HttpMethod,
    path: string,
    options?: RequestOptions & {
      readonly retryTimes?: number;
    },
  ) => Effect.Effect<void, EdApiFailure>;

  readonly getUserAndCourses: (options?: {
    readonly apiKey?: string;
  }) => Effect.Effect<Schema.Schema.Type<typeof UserResponse>, EdApiFailure>;

  readonly getRegion: (options?: {
    readonly requireAuth?: boolean;
    readonly retry?: boolean;
  }) => Effect.Effect<Schema.Schema.Type<typeof RegionResponse>, EdApiFailure>;

  readonly getThreads: (
    courseId: number,
    options?: {
      readonly category?: string;
      readonly offset?: number;
      readonly sort?: string;
      readonly limit?: number;
      readonly apiKey?: string;
    },
  ) => Effect.Effect<Schema.Schema.Type<typeof ThreadResponse>, EdApiFailure>;

  readonly searchThreads: (
    courseId: number,
    query: string,
    options?: {
      readonly sort?: string;
      readonly limit?: number;
    },
  ) => Effect.Effect<Schema.Schema.Type<typeof ThreadResponse>, EdApiFailure>;

  readonly getThreadDetail: (
    courseId: number,
    threadNumber: number,
  ) => Effect.Effect<
    Schema.Schema.Type<typeof ThreadDetailResponse>,
    EdApiFailure
  >;

  readonly markThreadViewed: (
    threadId: number,
  ) => Effect.Effect<boolean, EdApiFailure>;

  readonly starThread: (threadId: number) => Effect.Effect<void, EdApiFailure>;
  readonly unstarThread: (
    threadId: number,
  ) => Effect.Effect<void, EdApiFailure>;
  readonly upvoteThread: (
    threadId: number,
  ) => Effect.Effect<void, EdApiFailure>;
  readonly unvoteThread: (
    threadId: number,
  ) => Effect.Effect<void, EdApiFailure>;
  readonly upvoteComment: (
    commentId: number,
  ) => Effect.Effect<void, EdApiFailure>;
  readonly unvoteComment: (
    commentId: number,
  ) => Effect.Effect<void, EdApiFailure>;

  readonly postThread: (
    courseId: number,
    params: PostThreadParams,
    options?: { readonly apiKey?: string; readonly baseUrl?: string },
  ) => Effect.Effect<
    Schema.Schema.Type<typeof PostThreadResponse>,
    EdApiFailure
  >;

  readonly editThread: (
    threadId: number,
    params: EditThreadParams,
    options?: { readonly apiKey?: string; readonly baseUrl?: string },
  ) => Effect.Effect<
    Schema.Schema.Type<typeof PutThreadResponse>,
    EdApiFailure
  >;

  readonly postComment: (
    threadId: number,
    params: PostCommentParams,
    options?: { readonly apiKey?: string; readonly baseUrl?: string },
  ) => Effect.Effect<
    Schema.Schema.Type<typeof CommentMutationResponse>,
    EdApiFailure
  >;

  readonly editComment: (
    commentId: number,
    params: EditCommentParams,
    options?: { readonly apiKey?: string; readonly baseUrl?: string },
  ) => Effect.Effect<
    Schema.Schema.Type<typeof CommentMutationResponse>,
    EdApiFailure
  >;

  readonly submitCodeRun: (
    courseId: number,
    payload: CodeRunSubmitPayload,
  ) => Effect.Effect<
    Schema.Schema.Type<typeof CodeRunReceiptResponse>,
    EdApiFailure
  >;
}

export class EdApiClient extends Context.Service<
  EdApiClient,
  EdApiClientShape
>()("EdGo/EdApiClient") {}

// ---------------------------------------------------------------------------
// Internal Response Error Parsing

function mapHttpErrorResponse(
  response: HttpClientResponse.HttpClientResponse,
  fallbackMessage: string,
): Effect.Effect<never, AuthError | AccessError | NetworkError | ApiHttpError> {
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

    const status = response.status;
    if (status === 401) {
      return yield* Effect.fail(new AuthError({ message, status, code }));
    }
    if (
      status === 403 ||
      status === 404 ||
      message.trim().toLowerCase() === "forbidden"
    ) {
      return yield* Effect.fail(new AccessError({ message, status, code }));
    }
    if (status === 408 || status === 502 || status === 503 || status === 504) {
      return yield* Effect.fail(new NetworkError({ message, status, code }));
    }
    return yield* Effect.fail(new ApiHttpError({ message, status, code }));
  });
}

function extractInlineApiError(
  rawJson: unknown,
  status: number,
  expectedKey: string,
): AccessError | ApiHttpError | null {
  if (
    rawJson &&
    typeof rawJson === "object" &&
    !(expectedKey in rawJson) &&
    "message" in rawJson
  ) {
    const obj = rawJson as { message?: unknown; code?: unknown };
    if (typeof obj.message === "string" && obj.message.trim().length > 0) {
      const message = obj.message.trim();
      const code = typeof obj.code === "string" ? obj.code : undefined;
      if (message.toLowerCase() === "forbidden") {
        return new AccessError({ message, status, code });
      }
      return new ApiHttpError({ message, status, code });
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Live Implementation Layer

export const EdApiClientLayer = Layer.effect(
  EdApiClient,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const session = yield* SessionService;

    const buildRequest = (
      method: HttpMethod,
      path: string,
      options?: RequestOptions,
    ): Effect.Effect<HttpClientRequest.HttpClientRequest, EdApiFailure> =>
      Effect.gen(function* () {
        const baseUrl = options?.baseUrl ?? ED_API_BASE_URL;
        const url = path.startsWith("http") ? path : `${baseUrl}${path}`;
        const requireAuth = options?.requireAuth !== false;

        let req =
          method === "get"
            ? HttpClientRequest.get(url)
            : method === "post"
              ? HttpClientRequest.post(url)
              : HttpClientRequest.put(url);

        if (requireAuth) {
          const apiKey = options?.apiKey ?? (yield* session.getApiKey());
          req = HttpClientRequest.bearerToken(req, apiKey);
        } else if (options?.apiKey) {
          req = HttpClientRequest.bearerToken(req, options.apiKey);
        }

        req = HttpClientRequest.acceptJson(req);

        if (options?.body !== undefined) {
          req = HttpClientRequest.bodyJsonUnsafe(req, options.body);
        }

        return req;
      });

    const executeRequest = (
      method: HttpMethod,
      path: string,
      options?: RequestOptions,
    ): Effect.Effect<HttpClientResponse.HttpClientResponse, EdApiFailure> =>
      Effect.gen(function* () {
        const request = yield* buildRequest(method, path, options);
        const networkLabel =
          options?.networkActionLabel ?? `${method.toUpperCase()} ${path}`;
        return yield* client.execute(request).pipe(
          Effect.mapError(
            (cause) =>
              new NetworkError({
                message: `Network error ${networkLabel}: ${String(cause)}`,
                cause,
              }),
          ),
        );
      });

    const requestJson: EdApiClientShape["requestJson"] = (
      method,
      path,
      schema,
      options,
    ) =>
      Effect.gen(function* () {
        const response = yield* executeRequest(method, path, options);
        if (response.status < 200 || response.status >= 300) {
          return yield* mapHttpErrorResponse(
            response,
            options?.fallbackErrorMessage ?? `Request failed for ${path}`,
          );
        }
        const decodeLabel = options?.decodeActionLabel ?? path;
        const rawJson = yield* response.json.pipe(
          Effect.mapError(
            (cause) =>
              new DecodeError({
                message: `Unexpected response ${decodeLabel}: ${String(cause)}`,
                cause,
              }),
          ),
        );
        if (options?.expectedKey) {
          const inlineError = extractInlineApiError(
            rawJson,
            response.status,
            options.expectedKey,
          );
          if (inlineError) {
            return yield* Effect.fail(inlineError);
          }
        }
        return yield* Schema.decodeUnknownEffect(schema)(rawJson).pipe(
          Effect.mapError(
            (cause) =>
              new DecodeError({
                message: `Unexpected response ${decodeLabel}: ${String(cause)}`,
                cause,
              }),
          ),
        );
      });

    const requestNoContent: EdApiClientShape["requestNoContent"] = (
      method,
      path,
      options,
    ) => {
      const base = Effect.gen(function* () {
        const response = yield* executeRequest(method, path, options);
        if (response.status < 200 || response.status >= 300) {
          return yield* mapHttpErrorResponse(
            response,
            options?.fallbackErrorMessage ?? `Request failed for ${path}`,
          );
        }
      });

      if (options?.retryTimes && options.retryTimes > 0) {
        return base.pipe(
          Effect.retry({
            schedule: Schedule.recurs(options.retryTimes),
            while: isRetryableApiError,
          }),
        );
      }
      return base;
    };

    const actionPost = (path: string) =>
      requestNoContent("post", path, {
        fallbackErrorMessage: `Thread action failed for ${path}`,
        retryTimes: DEFAULT_ACTION_MAX_RETRIES,
      });

    const getUserAndCourses: EdApiClientShape["getUserAndCourses"] = (
      options,
    ) =>
      requestJson("get", "/user", UserResponse, {
        apiKey: options?.apiKey,
        fallbackErrorMessage: "Failed to fetch user and courses",
      });

    const getRegion: EdApiClientShape["getRegion"] = (options) => {
      const req = requestJson("get", "/region", RegionResponse, {
        requireAuth: options?.requireAuth ?? true,
        fallbackErrorMessage: "Failed to fetch region",
      });
      if (options?.retry) {
        return req.pipe(
          Effect.retry({
            schedule: Schedule.exponential(Duration.seconds(1)),
            times: 5,
            while: isRetryableApiError,
          }),
        );
      }
      return req;
    };

    const getThreads: EdApiClientShape["getThreads"] = (courseId, options) => {
      const {
        category,
        offset,
        sort = "new",
        limit = DEFAULT_THREAD_PAGE_SIZE,
        apiKey,
      } = options ?? {};
      const params = new URLSearchParams({ sort, limit: String(limit) });
      if (category) params.set("category", category);
      if (offset !== undefined) params.set("offset", String(offset));

      return requestJson(
        "get",
        `/courses/${courseId}/threads?${params.toString()}`,
        ThreadResponse,
        {
          apiKey,
          expectedKey: "threads",
          fallbackErrorMessage: `Failed to fetch threads for course ${courseId}`,
        },
      );
    };

    const searchThreads: EdApiClientShape["searchThreads"] = (
      courseId,
      query,
      options,
    ) => {
      const { sort = "relevance", limit = 20 } = options ?? {};
      const params = new URLSearchParams({
        query,
        sort,
        limit: String(limit),
      });
      return requestJson(
        "get",
        `/courses/${courseId}/threads/search?${params.toString()}`,
        ThreadResponse,
        {
          expectedKey: "threads",
          fallbackErrorMessage: `Failed to search threads in course ${courseId}`,
        },
      );
    };

    const getThreadDetail: EdApiClientShape["getThreadDetail"] = (
      courseId,
      threadNumber,
    ) =>
      requestJson(
        "get",
        `/courses/${courseId}/threads/${threadNumber}`,
        ThreadDetailResponse,
        {
          expectedKey: "thread",
          fallbackErrorMessage: `Failed to fetch thread #${threadNumber} in course ${courseId}`,
        },
      );

    const markThreadViewed: EdApiClientShape["markThreadViewed"] = (threadId) =>
      executeRequest("get", `/threads/${threadId}?view=1`, {
        fallbackErrorMessage: `Failed to mark thread ${threadId} viewed`,
      }).pipe(
        Effect.map(
          (response) => response.status >= 200 && response.status < 300,
        ),
      );

    const postThread: EdApiClientShape["postThread"] = (
      courseId,
      params,
      options,
    ) =>
      requestJson("post", `/courses/${courseId}/threads`, PostThreadResponse, {
        ...options,
        body: buildPostThreadPayload(params),
        networkActionLabel: "posting thread",
        fallbackErrorMessage: "Failed to create thread",
        decodeActionLabel: "creating thread",
      });

    const editThread: EdApiClientShape["editThread"] = (
      threadId,
      params,
      options,
    ) =>
      requestJson("put", `/threads/${threadId}`, PutThreadResponse, {
        ...options,
        body: buildEditThreadPayload(params),
        networkActionLabel: "editing thread",
        fallbackErrorMessage: "Failed to save thread changes",
        decodeActionLabel: "editing thread",
      });

    const postComment: EdApiClientShape["postComment"] = (
      threadId,
      params,
      options,
    ) =>
      requestJson(
        "post",
        `/threads/${threadId}/comments`,
        CommentMutationResponse,
        {
          ...options,
          body: buildPostCommentPayload(params),
          networkActionLabel: "posting comment",
          fallbackErrorMessage: "Failed to post comment",
          decodeActionLabel: "posting comment",
        },
      );

    const editComment: EdApiClientShape["editComment"] = (
      commentId,
      params,
      options,
    ) =>
      requestJson("put", `/comments/${commentId}`, CommentMutationResponse, {
        ...options,
        body: buildEditCommentPayload(params),
        networkActionLabel: "editing comment",
        fallbackErrorMessage: "Failed to save comment changes",
        decodeActionLabel: "editing comment",
      });

    const submitCodeRun: EdApiClientShape["submitCodeRun"] = (
      courseId,
      payload,
    ) =>
      requestJson(
        "post",
        `/courses/${courseId}/snippets/run`,
        CodeRunReceiptResponse,
        {
          body: payload,
          networkActionLabel: "submitting code run",
          fallbackErrorMessage: "Failed to submit code run",
          decodeActionLabel: "submitting code run",
        },
      );

    return {
      requestJson,
      requestNoContent,
      getUserAndCourses,
      getRegion,
      getThreads,
      searchThreads,
      getThreadDetail,
      markThreadViewed,
      starThread: (threadId) => actionPost(`/threads/${threadId}/star`),
      unstarThread: (threadId) => actionPost(`/threads/${threadId}/unstar`),
      upvoteThread: (threadId) => actionPost(`/threads/${threadId}/upvote`),
      unvoteThread: (threadId) => actionPost(`/threads/${threadId}/unvote`),
      upvoteComment: (commentId) => actionPost(`/comments/${commentId}/upvote`),
      unvoteComment: (commentId) => actionPost(`/comments/${commentId}/unvote`),
      postThread,
      editThread,
      postComment,
      editComment,
      submitCodeRun,
    };
  }),
);
