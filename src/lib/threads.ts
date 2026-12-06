import { Effect, type Schema } from "effect";
import {
  DEFAULT_THREAD_PAGE_SIZE,
  EdApiClient,
} from "@/src/lib/effect/edApiClient";
import {
  type AppError,
  type EdApiFailure,
  isAccessError,
} from "@/src/lib/effect/errors";
import { SessionService } from "@/src/lib/effect/session";
import { ThreadStore } from "@/src/lib/effect/threadStore";
import type { ThreadResponse } from "@/src/lib/schema";

export const PAGE_SIZE = DEFAULT_THREAD_PAGE_SIZE;

export const isThreadAccessError = isAccessError;

// ---------------------------------------------------------------------------
// API Effect Programs (require EdApiClient)

export function fetchThreadDetail(courseId: number, threadNumber: number) {
  return EdApiClient.use((api) => api.getThreadDetail(courseId, threadNumber));
}

export function sendThreadViewed(threadId: number) {
  return Effect.gen(function* () {
    const session = yield* SessionService;
    const store = yield* ThreadStore;
    const api = yield* EdApiClient;

    const sessionEpoch = yield* session.getSessionEpoch();
    const seen = yield* store
      .markThreadSeen(threadId, { sessionEpoch })
      .pipe(Effect.catch(() => Effect.succeed(true)));
    if (!seen || (yield* session.getSessionEpoch()) !== sessionEpoch) {
      return false;
    }

    return yield* store.trackThreadView(
      threadId,
      api.markThreadViewed(threadId),
      { sessionEpoch },
    );
  });
}

export function starThread(threadId: number) {
  return EdApiClient.use((api) => api.starThread(threadId));
}

export function unstarThread(threadId: number) {
  return EdApiClient.use((api) => api.unstarThread(threadId));
}

export function upvoteThread(threadId: number) {
  return EdApiClient.use((api) => api.upvoteThread(threadId));
}

export function unvoteThread(threadId: number) {
  return EdApiClient.use((api) => api.unvoteThread(threadId));
}

export function upvoteComment(commentId: number) {
  return EdApiClient.use((api) => api.upvoteComment(commentId));
}

export function unvoteComment(commentId: number) {
  return EdApiClient.use((api) => api.unvoteComment(commentId));
}

export function fetchThreadsFromApi(
  courseId: number,
  options?: {
    category?: string;
    offset?: number;
    sort?: string;
    limit?: number;
    apiKey?: string;
  },
): Effect.Effect<
  Schema.Schema.Type<typeof ThreadResponse>,
  EdApiFailure,
  EdApiClient
> {
  return EdApiClient.use((api) => api.getThreads(courseId, options));
}

export function searchThreads(
  courseId: number,
  query: string,
  options?: { sort?: string; limit?: number },
): Effect.Effect<
  Schema.Schema.Type<typeof ThreadResponse>,
  EdApiFailure,
  EdApiClient
> {
  return EdApiClient.use((api) => api.searchThreads(courseId, query, options));
}

// ---------------------------------------------------------------------------
// Composed Sync Programs (EdApiClient + ThreadStore + SessionService)

export function searchAndSyncThreads(
  courseId: number,
  query: string,
  options?: { sort?: string; limit?: number },
): Effect.Effect<
  Schema.Schema.Type<typeof ThreadResponse>,
  AppError,
  EdApiClient | ThreadStore | SessionService
> {
  return Effect.gen(function* () {
    const session = yield* SessionService;
    const api = yield* EdApiClient;
    const store = yield* ThreadStore;

    const sessionEpoch = yield* session.getSessionEpoch();
    const readStateVersion = yield* store.captureReadStateVersion();
    const response = yield* api.searchThreads(courseId, query, options);
    yield* store.upsertThreads(courseId, response.threads, {
      sessionEpoch,
      readStateVersion,
    });
    return response;
  });
}

export interface SyncPageResult {
  readonly threadCount: number;
  readonly nextOffset: number;
  readonly endOfPages: boolean;
}

export function syncCoursePage(
  courseId: number,
  options?: {
    readonly category?: string;
    readonly offset?: number;
    readonly sort?: string;
    readonly limit?: number;
  },
): Effect.Effect<
  SyncPageResult,
  AppError,
  EdApiClient | ThreadStore | SessionService
> {
  const offset = options?.offset ?? 0;
  const pageSize = options?.limit ?? PAGE_SIZE;

  return Effect.gen(function* () {
    const session = yield* SessionService;
    const api = yield* EdApiClient;
    const store = yield* ThreadStore;

    const sessionEpoch = yield* session.getSessionEpoch();
    const readStateVersion = yield* store.captureReadStateVersion();
    const response = yield* api.getThreads(courseId, {
      category: options?.category,
      offset,
      sort: options?.sort,
      limit: pageSize,
    });

    yield* store.syncCourseThreadsPage(courseId, response.threads, {
      category: options?.category,
      sort: options?.sort,
      sessionEpoch,
      readStateVersion,
    });

    if (response.threads.length === 0) {
      return { threadCount: 0, nextOffset: offset, endOfPages: true };
    }
    return {
      threadCount: response.threads.length,
      nextOffset: offset + pageSize,
      endOfPages: false,
    };
  }).pipe(
    Effect.catchIf(isAccessError, (err) =>
      Effect.logWarning(
        `[syncCoursePage] course ${courseId} is inaccessible (${err.message}), skipping`,
      ).pipe(
        Effect.as<SyncPageResult>({
          threadCount: 0,
          nextOffset: offset,
          endOfPages: true,
        }),
      ),
    ),
    Effect.tap((result) =>
      result.endOfPages
        ? Effect.log("[syncCoursePage] reached end of pages")
        : Effect.log(
            `[syncCoursePage] fetched ${result.threadCount} threads (offset: ${offset}, next: ${result.nextOffset})`,
          ),
    ),
    Effect.tapError((err) =>
      Effect.logError("[syncCoursePage] failed to sync threads", err),
    ),
  );
}

export function syncPageProgram(
  courseId: number,
  category: string | undefined,
  offset: number,
): Effect.Effect<
  SyncPageResult,
  AppError,
  EdApiClient | ThreadStore | SessionService
> {
  return syncCoursePage(courseId, { category, offset });
}
