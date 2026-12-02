import type { ThemedToken } from "@shikijs/core";
import { cn } from "cn";
import { Effect, Fiber } from "effect";
import { useGlobalSearchParams } from "expo-router";
import { PlayIcon } from "phosphor-react-native";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  Text,
  useColorScheme,
  View,
} from "react-native";
import {
  type CodeRunResultT,
  decodeFontStyle,
  isLangRunnable,
  LANG_TO_READABLE_LANG,
  runCode,
} from "@/src/lib/codeRunner";
import { interruptFiber } from "@/src/lib/utils";
import { useHighlighter } from "@/src/providers/highlightProvider";

interface CodeBlockProps {
  code: string;
  lang?: string;
  lineNumbers?: boolean;
  /** When true, renders a "Run" button beneath the code. */
  runnable?: boolean;
}

// Shared style code lines as each line is a sibling <Text>.
const CODE_LINE_CLASSNAME =
  "font-mono text-sm text-gray-800 dark:text-gray-100";

function renderLine(
  line: ThemedToken[],
  lineKey: string,
  lineNumbers?: boolean,
): React.ReactNode {
  const gutter = lineNumbers ? (
    <Text className="text-gray-400 dark:text-gray-500">
      {`${parseInt(lineKey) + 1}`.padStart(3, " ") + " "}
    </Text>
  ) : null;
  if (line.length === 0) {
    // Preserve blank lines so vertical spacing stays correct.
    return (
      <Text key={lineKey} className={CODE_LINE_CLASSNAME} selectable>
        {gutter}{" "}
      </Text>
    );
  }
  return (
    <Text key={lineKey} className={CODE_LINE_CLASSNAME} selectable>
      {gutter}
      {line.map((token, i) => (
        <Text
          key={`${lineKey}-${i}`}
          style={{
            ...(token.color ? { color: token.color } : {}),
            ...decodeFontStyle(token.fontStyle),
          }}
        >
          {token.content}
        </Text>
      ))}
    </Text>
  );
}

export default function CodeBlock({
  code,
  lang,
  lineNumbers,
  runnable,
}: CodeBlockProps) {
  const { ready, error, tokenize } = useHighlighter();
  const colorScheme = useColorScheme();
  const theme = colorScheme === "dark" ? "github-dark" : "github-light";
  const resolvedLang = lang ?? "text";
  const canRun = Boolean(runnable && isLangRunnable(resolvedLang));

  // The effect only mutates state from the async callback (never synchronously),
  // so staleness is detected during render by comparing the stored inputs.
  const [result, setResult] = useState<{
    code: string;
    lang: string;
    theme: string;
    tokens: ThemedToken[][] | null;
  } | null>(null);

  const [runResult, setRunResult] = useState<CodeRunResultT | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const runFiberRef = useRef<Fiber.Fiber<any, any> | null>(null);

  useEffect(() => {
    if (!ready || error) return;
    const program = Effect.gen(function* () {
      const tokenResult = yield* Effect.tryPromise({
        try: () => tokenize(code, resolvedLang, theme),
        catch: (err) => (err instanceof Error ? err : new Error(String(err))),
      });
      setResult({ code, lang: resolvedLang, theme, tokens: tokenResult });
    });
    const fiber = Effect.runFork(program);
    return () => {
      Effect.runFork(Fiber.interrupt(fiber));
    };
  }, [code, resolvedLang, theme, ready, error, tokenize]);

  const { courseid } = useGlobalSearchParams();
  const courseIdNum = courseid
    ? Number(Array.isArray(courseid) ? courseid[0] : courseid)
    : NaN;

  const handleRun = () => {
    if (runFiberRef.current) return;
    if (Number.isNaN(courseIdNum)) {
      setRunError("Cannot run code: course ID is unavailable in this context.");
      return;
    }
    setRunning(true);
    setRunResult(null);
    setRunError(null);
    let fiber: Fiber.Fiber<any, any> | null = null;
    let completedDuringFork = false;
    const program = runCode(courseIdNum, code, resolvedLang).pipe(
      // Bound the whole run so a hung submit or silent websocket close can't
      // spin forever; the timeout failure is interrupted, which also triggers
      // the AbortSignal cleanup inside streamCodeRunResult.
      Effect.timeout("180 seconds"),
      Effect.tap((res) => Effect.sync(() => setRunResult(res))),
      Effect.tapError((err) =>
        Effect.sync(() => {
          const message = err instanceof Error ? err.message : String(err);
          setRunError(message);
          console.warn("Code run failed:", err);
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
    fiber = Effect.runFork(program);
    if (!completedDuringFork) {
      runFiberRef.current = fiber;
    }
  };

  useEffect(
    () => () => {
      interruptFiber(runFiberRef);
    },
    [],
  );

  const tokens =
    result &&
    result.code === code &&
    result.lang === resolvedLang &&
    result.theme === theme
      ? result.tokens
      : null;

  return (
    <View className="my-2">
      <View
        className={cn(
          "flex w-full flex-row justify-between rounded-t-lg p-3",
          theme === "github-dark" ? "bg-gray-900" : "bg-gray-50",
        )}
      >
        <Text className="font-mono-bold text-sm text-gray-800 dark:text-gray-100">
          {lang ? LANG_TO_READABLE_LANG[lang] : "Unknown Language"}
        </Text>
        {canRun && (
          <Pressable
            onPress={handleRun}
            disabled={running}
            className="flex-row items-center gap-x-1 self-start rounded-lg bg-[#70069f] px-3 py-1.5"
          >
            <Text className="text-sm font-semibold text-white">
              {running ? "Running..." : "Run"}
            </Text>
            <PlayIcon size={14} color="white" weight="fill" />
          </Pressable>
        )}
      </View>

      {tokens ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className={cn(
            "rounded-b-lg p-3",
            theme === "github-dark" ? "bg-gray-900" : "bg-gray-50",
          )}
        >
          <View>
            {tokens.map((line, i) => renderLine(line, `${i}`, lineNumbers))}
          </View>
        </ScrollView>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="rounded-lg bg-gray-200 p-3 dark:bg-gray-800"
        >
          <Text
            className="font-mono text-sm text-gray-800 dark:text-gray-100"
            selectable
          >
            {code}
          </Text>
        </ScrollView>
      )}

      {running ? (
        <View className="mt-2 rounded-lg bg-gray-900 p-3">
          <Text className="font-mono text-sm text-gray-400">Running…</Text>
        </View>
      ) : null}

      {runResult ? (
        <View className="mt-2 overflow-hidden rounded-lg">
          <View
            className={cn(
              "px-3 py-1.5",
              runResult.exit_code === 0 ? "bg-green-900" : "bg-red-900",
            )}
          >
            <Text className="font-mono-bold text-xs tracking-wide text-gray-100 uppercase">
              {runResult.exit_code === 0 ? "Success" : "Failed"} · exit{" "}
              {runResult.exit_code}
            </Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="bg-gray-900 p-3"
          >
            <View>
              {runResult.stdout ? (
                <Text className="font-mono text-sm text-gray-100" selectable>
                  {runResult.stdout}
                </Text>
              ) : null}
              {runResult.stderr ? (
                <Text className="font-mono text-sm text-red-400" selectable>
                  {runResult.stderr}
                </Text>
              ) : null}
              {!runResult.stdout && !runResult.stderr ? (
                <Text className="font-mono text-sm text-gray-500">
                  (no output)
                </Text>
              ) : null}
            </View>
          </ScrollView>
        </View>
      ) : null}

      {runError ? (
        <View className="mt-2 rounded-lg bg-red-950 p-3">
          <Text className="font-mono-bold mb-1 text-xs tracking-wide text-red-300 uppercase">
            Error
          </Text>
          <Text className="font-mono text-sm text-red-300" selectable>
            {runError}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
