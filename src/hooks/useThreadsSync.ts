import { Effect, Fiber } from "effect";
import { useEffect, useRef, useState } from "react";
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
  const fiberRef = useRef<Fiber.Fiber<any, any> | null>(null);

  function fetchAndSync(mode: SyncMode, offset?: number) {
    const previousFiber = fiberRef.current;
    fiberRef.current = null;

    const program = Effect.gen(function* () {
      if (previousFiber) {
        yield* Fiber.interrupt(previousFiber);
      }
      yield* Effect.sync(() => {
        if (mode === "refresh") {
          offsetRef.current = 0;
          setEndOfPages(false);
          setRefreshing(true);
        } else {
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
          setLoading(false);
          setRefreshing(false);
        }),
      ),
    );

    fiberRef.current = Effect.runFork(program);
  }

  useEffect(() => {
    offsetRef.current = 0;
    fetchAndSync("initial", 0);
    return () => interruptFiber(fiberRef);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- It is meant to only run on initial mount
  }, []);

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
