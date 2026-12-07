import { Effect, type Fiber } from "effect";
import { useEffect, useRef, useState } from "react";
import { useAppRuntime } from "@/src/lib/effect/runtime";
import { searchAndSyncThreads } from "@/src/lib/threads";
import { interruptFiber } from "@/src/lib/utils";

export function useSearchSync(
  courseId: number,
  params: { query: string; sort: string } | null,
) {
  const runtime = useAppRuntime();
  const [isSearching, setIsSearching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fiberRef = useRef<Fiber.Fiber<unknown, unknown> | null>(null);
  const activeRequestIdRef = useRef<symbol | null>(null);

  const trimmed = (params?.query ?? "").trim();
  const sort = params?.sort ?? "relevance";
  const isActive = trimmed.length > 0;

  useEffect(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    interruptFiber(fiberRef);

    const requestId = Symbol();
    activeRequestIdRef.current = requestId;

    if (!isActive) {
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;

      const program = searchAndSyncThreads(courseId, trimmed, {
        sort,
      }).pipe(
        Effect.tapError((err) =>
          Effect.logError("[useSearchSync] API search failed:", err),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            if (activeRequestIdRef.current === requestId) {
              setIsSearching(false);
            }
          }),
        ),
      );
      fiberRef.current = runtime.runFork(program);
    }, 400);

    return () => {
      if (activeRequestIdRef.current === requestId) {
        activeRequestIdRef.current = null;
      }
      if (debounceRef.current) clearTimeout(debounceRef.current);
      interruptFiber(fiberRef);
    };
  }, [courseId, trimmed, sort, runtime, isActive]);

  return {
    isSearching: isActive && isSearching,
  };
}
