import { Effect, type Schema } from "effect";
import { parseXml } from "react-native-turboxml";
import { isXmlNode, type XmlNode } from "@/src/lib/renderXML";
import type { ThreadDetailResponse } from "@/src/lib/schema";
import {
  getCachedParsedXmlMap,
  getCachedThreadDetailFromDb,
  setCachedParsedXmlMap,
  upsertThreadDetailInDb,
} from "@/src/lib/threadDetailStore";
import { fetchThreadDetail } from "@/src/lib/threads";
import type { Db } from "@/src/providers/dbProvider";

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

async function parseXmlString(xmlString: string): Promise<XmlNode | null> {
  try {
    const result = await parseXml(xmlString);
    if (isXmlNode(result)) return result as XmlNode;
    const doc = (result as Record<string, unknown>)?.document;
    if (doc && isXmlNode(doc)) return doc as XmlNode;
    return null;
  } catch (e) {
    console.warn("[XML] Failed to parse:", e);
    return null;
  }
}

async function parseThreadXmlMap(
  thread: ThreadDetail,
  courseId: number,
  threadNumber: number,
): Promise<Map<string, XmlNode>> {
  const targets = collectXmlTargets(thread);
  const parsedXmlMap = new Map<string, XmlNode>();
  const results = await Promise.all(
    targets.map(async (target) => ({
      key: target.key,
      node: await parseXmlString(target.content),
    })),
  );
  for (const entry of results) {
    if (entry.node) {
      parsedXmlMap.set(entry.key, entry.node);
    }
  }
  setCachedParsedXmlMap(courseId, threadNumber, parsedXmlMap);
  return parsedXmlMap;
}

export async function readCachedThreadDetailData(
  db: Db,
  courseId: number,
  threadNumber: number,
): Promise<ThreadDetailData | null> {
  const cached = await getCachedThreadDetailFromDb(db, courseId, threadNumber);
  if (!cached) return null;

  const parsedXmlMap =
    getCachedParsedXmlMap(courseId, threadNumber) ??
    (await parseThreadXmlMap(cached.thread, courseId, threadNumber));

  return {
    thread: cached.thread,
    usersMap: buildUsersMap(cached.users),
    parsedXmlMap,
  };
}

export function loadFreshThreadDetailData(
  db: Db,
  courseId: number,
  threadNumber: number,
): Effect.Effect<ThreadDetailData, Error, never> {
  const program = Effect.gen(function* () {
    const response = yield* fetchThreadDetail(courseId, threadNumber);

    yield* Effect.tryPromise({
      try: () => upsertThreadDetailInDb(db, courseId, threadNumber, response),
      catch: (err) => (err instanceof Error ? err : new Error(String(err))),
    }).pipe(
      Effect.tapError((err) =>
        Effect.logWarning(
          `[Thread] Failed to cache thread detail #${threadNumber} in SQLite:`,
          err,
        ),
      ),
      Effect.catch(() => Effect.void),
    );

    const parsedXmlMap = yield* Effect.promise(() =>
      parseThreadXmlMap(response.thread, courseId, threadNumber),
    );

    return {
      thread: response.thread,
      usersMap: buildUsersMap(response.users),
      parsedXmlMap,
    };
  });
  return program as Effect.Effect<ThreadDetailData, Error, never>;
}
