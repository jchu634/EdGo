import { Effect, Fiber } from "effect";
import { useCallback, useEffect, useRef, useState } from "react";
import { syncPageProgram } from "@/src/lib/threads";
import { interruptFiber } from "@/src/lib/utils";
import { refreshAndroidWidgets } from "@/src/lib/widgets";
import { useDb } from "@/src/providers/dbProvider";

type SyncMode = "initial" | "refresh" | "page";

export function useThreadsSync(courseId: number, category?: string) {
  const db = useDb();
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const offsetRef = useRef(0);
  const [endOfPages, setEndOfPages] = useState(false);
  const fiberRef = useRef<Fiber.Fiber<unknown, unknown> | null>(null);
  const activeSyncIdRef = useRef(0);

  const fetchAndSync = useCallback(
    (mode: SyncMode, offset?: number) => {
      const previousFiber = fiberRef.current;
      fiberRef.current = null;
      const syncId = activeSyncIdRef.current + 1;
      activeSyncIdRef.current = syncId;

      const program = Effect.gen(function* () {
        if (previousFiber) {
          yield* Fiber.interrupt(previousFiber);
        }
        yield* Effect.sync(() => {
          if (activeSyncIdRef.current !== syncId) return;
          if (mode === "refresh") {
            offsetRef.current = 0;
            setEndOfPages(false);
            setRefreshing(true);
          } else {
            if (mode === "initial") {
              offsetRef.current = 0;
              setEndOfPages(false);
            }
            setLoading(true);
          }
        });
        const actualOffset = offset ?? offsetRef.current;
        const result = yield* syncPageProgram(
          db,
          courseId,
          category,
          actualOffset,
        );
        yield* Effect.sync(() => {
          if (activeSyncIdRef.current !== syncId) return;
          if (result.threadCount > 0) {
            refreshAndroidWidgets();
          }
          if (result.endOfPages) {
            setEndOfPages(true);
          } else {
            offsetRef.current = result.nextOffset;
          }
        });
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            if (activeSyncIdRef.current === syncId) {
              setLoading(false);
              setRefreshing(false);
            }
          }),
        ),
      );

      fiberRef.current = Effect.runFork(program);
    },
    [db, courseId, category],
  );

  useEffect(() => {
    offsetRef.current = 0;
    setEndOfPages(false);
    fetchAndSync("initial", 0);
    return () => {
      activeSyncIdRef.current += 1;
      interruptFiber(fiberRef);
    };
  }, [fetchAndSync]);

  function refresh() {
    fetchAndSync("refresh", 0);
  }

  function fetchMore() {
    if (endOfPages || loading || refreshing) return;
    fetchAndSync("page");
  }

  return {
    loading,
    refreshing,
    fetchMore,
    refresh,
    endOfPages,
  };
}
