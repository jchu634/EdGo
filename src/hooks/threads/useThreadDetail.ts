import { Effect, type Fiber } from "effect";
import { useCallback, useEffect, useRef, useState } from "react";
import { useThreadRow } from "@/src/hooks/threads/useThreadRow";
import type { XmlNode } from "@/src/lib/document/xmlAst";
import { useAppRuntime } from "@/src/lib/effect/runtime";
import {
  loadFreshThreadDetailData,
  readCachedThreadDetailData,
  type ThreadDetail,
  type ThreadDetailData,
  type UsersMap,
} from "@/src/lib/thread-detail";
import { sendThreadViewed } from "@/src/lib/threads";
import { interruptFiber } from "@/src/lib/utils";

const EMPTY_USERS: UsersMap = new Map();
const EMPTY_XML: Map<string, XmlNode> = new Map();

export function useThreadDetail(
  courseId: number,
  threadNumber: number,
  options?: { sendViewed?: boolean },
) {
  const runtime = useAppRuntime();
  const sendViewed = options?.sendViewed ?? true;
  const [data, setData] = useState<ThreadDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [cacheSettled, setCacheSettled] = useState(false);
  const [trackedKey, setTrackedKey] = useState<string | null>(null);
  const fiberRef = useRef<Fiber.Fiber<unknown, unknown> | null>(null);

  const { row: threadRow, loaded: rowLoaded } = useThreadRow(
    courseId,
    threadNumber,
  );
  const isHidden = threadRow?.isHidden ?? false;

  const cacheKey = `${courseId}:${threadNumber}`;
  if (cacheKey !== trackedKey) {
    setTrackedKey(cacheKey);
    setData(null);
    setLoading(true);
    setCacheSettled(false);
  }

  useEffect(() => {
    let cancelled = false;
    runtime
      .runPromise(readCachedThreadDetailData(courseId, threadNumber))
      .then((cached) => {
        if (cancelled) return;
        if (cached) {
          setData((prev) => prev ?? cached);
          setLoading(false);
        }
        setCacheSettled(true);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn("[Thread] Failed to read cached thread detail:", err);
        setCacheSettled(true);
      });
    return () => {
      cancelled = true;
    };
  }, [runtime, courseId, threadNumber]);

  const fetchFresh = useCallback(() => {
    interruptFiber(fiberRef);

    const program = loadFreshThreadDetailData(courseId, threadNumber).pipe(
      Effect.match({
        onFailure: (err) => {
          console.error("[Thread] Failed to load thread detail:", err);
          setLoading(false);
        },
        onSuccess: (fresh) => {
          setData(fresh);
          setLoading(false);
        },
      }),
    );
    fiberRef.current = runtime.runFork(program);
  }, [runtime, courseId, threadNumber]);

  useEffect(() => {
    // Wait for the DB row lookup so we know whether the thread is hidden before
    // deciding to hit the API. A hidden thread returns nothing from the server,
    // so we serve only the cached copy.
    if (!rowLoaded || isHidden) return;

    fetchFresh();

    return () => {
      interruptFiber(fiberRef);
    };
  }, [rowLoaded, isHidden, fetchFresh]);

  useEffect(() => {
    if (rowLoaded && isHidden && cacheSettled) {
      setLoading(false);
    }
  }, [rowLoaded, isHidden, cacheSettled]);

  const reload = useCallback(() => {
    if (isHidden) return;
    fetchFresh();
  }, [isHidden, fetchFresh]);

  const applyLocalMutation = useCallback(
    (updater: (prev: ThreadDetailData) => ThreadDetailData) => {
      setData((prev) => (prev ? updater(prev) : prev));
    },
    [],
  );

  const matchingThreadRow =
    threadRow &&
    threadRow.courseId === courseId &&
    threadRow.number === threadNumber
      ? threadRow
      : undefined;
  const threadId = data?.thread.id ?? matchingThreadRow?.id ?? null;
  useEffect(() => {
    if (!sendViewed || !rowLoaded || threadId === null || isHidden) return;
    runtime.runFork(sendThreadViewed(threadId).pipe(Effect.ignore));
  }, [runtime, threadId, sendViewed, rowLoaded, isHidden]);

  return {
    thread: data?.thread ?? null,
    usersMap: data?.usersMap ?? EMPTY_USERS,
    parsedXmlMap: data?.parsedXmlMap ?? EMPTY_XML,
    loading,
    isHidden,
    reload,
    applyLocalMutation,
  };
}

export type { ThreadDetail, ThreadDetailData };
