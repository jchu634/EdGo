import { Effect, type Schema } from "effect";
import type { XmlNode } from "@/src/lib/document/xmlAst";
import { parseXml } from "@/src/lib/document/xmlParser";
import { EdApiClient } from "@/src/lib/effect/edApiClient";
import type { DbError, EdApiFailure } from "@/src/lib/effect/errors";
import { SessionService } from "@/src/lib/effect/session";
import { ThreadStore } from "@/src/lib/effect/threadStore";
import type { ThreadDetailResponse } from "@/src/lib/schema";
import {
  getCachedParsedXmlMap,
  setCachedParsedXmlMap,
} from "@/src/lib/threadDetailStore";

type ThreadDetailResponseT = Schema.Schema.Type<typeof ThreadDetailResponse>;

export type ThreadDetail = ThreadDetailResponseT["thread"];

export interface UsersMapValue {
  name: string;
  avatar: string | null;
}
export type UsersMap = Map<number, UsersMapValue>;

export interface ThreadDetailData {
  thread: ThreadDetail;
  usersMap: UsersMap;
  parsedXmlMap: Map<string, XmlNode>;
}

type NestedComment = ThreadDetail["comments"][number];

function buildUsersMap(users: ThreadDetailResponseT["users"]): UsersMap {
  const map: UsersMap = new Map();
  for (const u of users) {
    map.set(u.id, { name: u.name, avatar: u.avatar });
  }
  return map;
}

function flattenComments(comments: readonly NestedComment[]): NestedComment[] {
  const out: NestedComment[] = [];
  for (const c of comments) {
    out.push(c);
    if (c.comments.length > 0) out.push(...flattenComments(c.comments));
  }
  return out;
}

function collectXmlTargets(
  thread: ThreadDetail,
): { key: string; content: string }[] {
  const targets: { key: string; content: string }[] = [];
  if (thread.content) {
    targets.push({ key: "main", content: thread.content });
  }
  for (const c of flattenComments(thread.comments)) {
    if (c.content) {
      targets.push({ key: `comment-${c.id}`, content: c.content });
    }
  }
  for (const c of flattenComments(thread.answers)) {
    if (c.content) {
      targets.push({ key: `comment-${c.id}`, content: c.content });
    }
  }
  return targets;
}

function parseThreadXmlMap(
  thread: ThreadDetail,
  courseId: number,
  threadNumber: number,
): Map<string, XmlNode> {
  const targets = collectXmlTargets(thread);
  const parsedXmlMap = new Map<string, XmlNode>();
  for (const target of targets) {
    const node = parseXml(target.content);
    if (node) {
      parsedXmlMap.set(target.key, node);
    }
  }
  setCachedParsedXmlMap(courseId, threadNumber, parsedXmlMap);
  return parsedXmlMap;
}

export function readCachedThreadDetailData(
  courseId: number,
  threadNumber: number,
): Effect.Effect<ThreadDetailData | null, DbError, ThreadStore> {
  return Effect.gen(function* () {
    const store = yield* ThreadStore;
    const cached = yield* store.getCachedThreadDetail(courseId, threadNumber);
    if (!cached) return null;

    const parsedXmlMap =
      getCachedParsedXmlMap(courseId, threadNumber) ??
      parseThreadXmlMap(cached.thread, courseId, threadNumber);

    return {
      thread: cached.thread,
      usersMap: buildUsersMap(cached.users),
      parsedXmlMap,
    };
  });
}

export function loadFreshThreadDetailData(
  courseId: number,
  threadNumber: number,
): Effect.Effect<
  ThreadDetailData,
  EdApiFailure,
  EdApiClient | ThreadStore | SessionService
> {
  return Effect.gen(function* () {
    const session = yield* SessionService;
    const api = yield* EdApiClient;
    const store = yield* ThreadStore;

    const sessionEpoch = yield* session.getSessionEpoch();
    const response = yield* api.getThreadDetail(courseId, threadNumber);

    const parsedXmlMap = parseThreadXmlMap(
      response.thread,
      courseId,
      threadNumber,
    );

    // Persist to SQLite in the background (still serialized by ThreadStore's
    // writeSemaphore and guarded by sessionEpoch) so the UI renders immediately
    // without blocking on SQLite writes or course-sync write contention.
    yield* Effect.forkDetach(
      store
        .upsertThreadDetail(courseId, threadNumber, response, { sessionEpoch })
        .pipe(
          Effect.tapError((err) =>
            Effect.logWarning(
              `[Thread] Failed to cache thread detail #${threadNumber} in SQLite:`,
              err,
            ),
          ),
          Effect.catch(() => Effect.void),
        ),
    );

    return {
      thread: response.thread,
      usersMap: buildUsersMap(response.users),
      parsedXmlMap,
    };
  });
}
