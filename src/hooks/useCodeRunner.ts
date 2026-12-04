import { Effect, type Fiber } from "effect";
import { useGlobalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { type CodeRunResultT, runCode } from "@/src/lib/codeRunner";
import { useAppRuntime } from "@/src/lib/effect/runtime";
import { interruptFiber } from "@/src/lib/utils";

interface UseCodeRunnerOptions {
  courseId?: number;
  getCode: () => string;
  lang: string;
  enabled: boolean;
  logLabel?: string;
}

export function useCodeRunner({
  courseId,
  getCode,
  lang,
  enabled,
  logLabel = "Code run failed:",
}: UseCodeRunnerOptions) {
  const runtime = useAppRuntime();
  const [runResult, setRunResult] = useState<CodeRunResultT | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const runFiberRef = useRef<Fiber.Fiber<unknown, unknown> | null>(null);

  const params = useGlobalSearchParams();
  const routeCourseId = params.courseid
    ? Number(
        Array.isArray(params.courseid) ? params.courseid[0] : params.courseid,
      )
    : Number.NaN;
  const effectiveCourseId =
    typeof courseId === "number" && Number.isFinite(courseId)
      ? courseId
      : routeCourseId;

  useEffect(
    () => () => {
      interruptFiber(runFiberRef);
    },
    [],
  );

  const handleRun = useCallback(() => {
    if (runFiberRef.current || !enabled) return;
    if (Number.isNaN(effectiveCourseId)) {
      setRunError("Cannot run code: course ID is unavailable in this context.");
      return;
    }
    setRunning(true);
    setRunResult(null);
    setRunError(null);

    let fiber: Fiber.Fiber<unknown, unknown> | null = null;
    let completedDuringFork = false;
    const program = runCode(effectiveCourseId, getCode(), lang).pipe(
      // Bound the whole run so a hung submit or silent websocket close can't
      // spin forever; the timeout failure is interrupted, which also triggers
      // the AbortSignal cleanup inside streamCodeRunResult.
      Effect.timeout("180 seconds"),
      Effect.tap((res) => Effect.sync(() => setRunResult(res))),
      Effect.tapError((err) =>
        Effect.sync(() => {
          const message = err instanceof Error ? err.message : String(err);
          setRunError(message);
          console.warn(logLabel, err);
        }),
      ),
      Effect.ensuring(
        Effect.sync(() => {
          if (fiber === null) {
            completedDuringFork = true;
          } else if (runFiberRef.current === fiber) {
            runFiberRef.current = null;
          }
          setRunning(false);
        }),
      ),
    );
    fiber = runtime.runFork(program);
    if (!completedDuringFork) {
      runFiberRef.current = fiber;
    }
  }, [runtime, effectiveCourseId, enabled, getCode, lang, logLabel]);

  const clearOutput = useCallback(() => {
    setRunResult(null);
    setRunError(null);
  }, []);

  return {
    running,
    runResult,
    runError,
    handleRun,
    clearOutput,
  };
}
