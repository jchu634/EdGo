import { cn } from "cn";
import { Effect, type Fiber } from "effect";
import { useGlobalSearchParams } from "expo-router";
import { ListNumbersIcon, PlayIcon, XIcon } from "phosphor-react-native";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  Text,
  type TextInput,
  View,
} from "react-native";
import { useUniwind } from "uniwind";
import HighlightedCodeInput from "@/src/components/HighlightedCodeInput";
import {
  type CodeRunResultT,
  isLangRunnable,
  runCode,
} from "@/src/lib/codeRunner";
import {
  getCodeLanguageLabel,
  normalizeCodeLanguage,
} from "@/src/lib/editorBlocks";
import { interruptFiber } from "@/src/lib/utils";

export interface CodeEditorBlockProps {
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
  initialCode: string;
  language: string;
  runnable: boolean;
  lineNumbers: boolean;
  courseId?: number;
  editable?: boolean;
  onChangeCode: (nextCode: string) => void;
  onToggleRunnable: (nextRunnable: boolean) => void;
  onToggleLineNumbers: (nextLineNumbers: boolean) => void;
  onPressLanguage: () => void;
  onRemove: () => void;
  onFocus?: () => void;
}

export default function CodeEditorBlock({
  inputRef,
  initialCode,
  language,
  runnable,
  lineNumbers,
  courseId,
  editable = true,
  onChangeCode,
  onToggleRunnable,
  onToggleLineNumbers,
  onPressLanguage,
  onRemove,
  onFocus,
}: CodeEditorBlockProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const mutedIconColor = isDark ? "#9ca3af" : "#6b7280";

  const normalizedLang = normalizeCodeLanguage(language);
  const resolvedLang = normalizedLang || "txt";
  const langRunnable = isLangRunnable(resolvedLang);

  const latestCodeRef = useRef(initialCode);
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

  const handleRun = () => {
    if (runFiberRef.current || !langRunnable) return;
    if (Number.isNaN(effectiveCourseId)) {
      setRunError("Cannot run code: course ID is unavailable in this context.");
      return;
    }
    setRunning(true);
    setRunResult(null);
    setRunError(null);

    let fiber: Fiber.Fiber<unknown, unknown> | null = null;
    let completedDuringFork = false;
    const program = runCode(
      effectiveCourseId,
      latestCodeRef.current,
      resolvedLang,
    ).pipe(
      Effect.timeout("180 seconds"),
      Effect.tap((res) => Effect.sync(() => setRunResult(res))),
      Effect.tapError((err) =>
        Effect.sync(() => {
          const message = err instanceof Error ? err.message : String(err);
          setRunError(message);
          console.warn("Editor code run failed:", err);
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

  const clearOutput = () => {
    setRunResult(null);
    setRunError(null);
  };

  return (
    <View className="gap-y-2">
      <View className="overflow-hidden rounded-xl border border-gray-200 bg-gray-50 dark:border-neutral-800 dark:bg-neutral-950">
        {/* Header bar matching Attachment / block chrome */}
        <View className="flex-row items-center justify-between border-b border-gray-200 bg-gray-50 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-950">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose code language"
            disabled={!editable}
            onPress={onPressLanguage}
            className="rounded-md border border-gray-300 bg-white px-2.5 py-1 active:bg-gray-100 dark:border-neutral-700 dark:bg-neutral-900 dark:active:bg-neutral-800"
          >
            <Text className="font-mono-bold text-xs text-gray-800 dark:text-gray-100">
              {getCodeLanguageLabel(language)} ▾
            </Text>
          </Pressable>

          <View className="flex-row items-center gap-x-2">
            {langRunnable && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Run code"
                onPress={handleRun}
                disabled={running}
                className="flex-row items-center gap-x-1 rounded-lg bg-[#70069f] px-2.5 py-1 active:bg-purple-900"
              >
                <Text className="text-xs font-semibold text-white">
                  {running ? "Running..." : "Run"}
                </Text>
                <PlayIcon size={12} color="white" weight="fill" />
              </Pressable>
            )}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove code block"
              hitSlop={8}
              disabled={!editable}
              onPress={onRemove}
              className="rounded p-0.5 active:bg-gray-200 dark:active:bg-neutral-800"
            >
              <XIcon size={15} color={mutedIconColor} />
            </Pressable>
          </View>
        </View>

        {/* Snippet options bar: Runnable + Lines */}
        <View className="flex-row items-center gap-x-2 border-b border-gray-200 bg-gray-50 px-3 py-1.5 dark:border-neutral-800 dark:bg-neutral-950">
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Runnable"
            accessibilityState={{
              checked: runnable && langRunnable,
              disabled: !editable || !langRunnable,
            }}
            disabled={!editable || !langRunnable}
            onPress={() => onToggleRunnable(!runnable)}
            className={cn(
              "flex-row items-center gap-x-1 rounded-md border px-2 py-0.5",
              runnable && langRunnable
                ? "border-[#70069e] bg-[#70069e]"
                : "border-gray-300 bg-white dark:border-neutral-700 dark:bg-neutral-900",
              !langRunnable && "opacity-40",
            )}
          >
            <PlayIcon
              size={11}
              color={
                runnable && langRunnable
                  ? "#ffffff"
                  : isDark
                    ? "#cbd5e1"
                    : "#4b5563"
              }
              weight={runnable && langRunnable ? "fill" : "regular"}
            />
            <Text
              className={cn(
                "font-display-semibold text-[11px]",
                runnable && langRunnable
                  ? "text-white"
                  : "text-gray-700 dark:text-slate-300",
              )}
            >
              Runnable
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Lines"
            accessibilityState={{
              checked: lineNumbers,
              disabled: !editable,
            }}
            disabled={!editable}
            onPress={() => onToggleLineNumbers(!lineNumbers)}
            className={cn(
              "flex-row items-center gap-x-1 rounded-md border px-2 py-0.5",
              lineNumbers
                ? "border-[#70069e] bg-[#70069e]"
                : "border-gray-300 bg-white dark:border-neutral-700 dark:bg-neutral-900",
            )}
          >
            <ListNumbersIcon
              size={12}
              color={lineNumbers ? "#ffffff" : isDark ? "#cbd5e1" : "#4b5563"}
            />
            <Text
              className={cn(
                "font-display-semibold text-[11px]",
                lineNumbers
                  ? "text-white"
                  : "text-gray-700 dark:text-slate-300",
              )}
            >
              Lines
            </Text>
          </Pressable>
        </View>

        {/* Syntax-highlighted code editor */}
        <View className={isDark ? "bg-gray-900" : "bg-gray-50"}>
          <HighlightedCodeInput
            inputRef={inputRef}
            initialCode={initialCode}
            language={resolvedLang}
            lineNumbers={lineNumbers}
            editable={editable}
            placeholder="# Write code here..."
            minHeight={64}
            onFocus={onFocus}
            onChangeCode={(nextCode) => {
              latestCodeRef.current = nextCode;
              onChangeCode(nextCode);
            }}
          />
        </View>
      </View>

      {/* Debug run output matching CodeBlock.tsx */}
      {running ? (
        <View className="rounded-lg bg-gray-900 p-3">
          <Text className="font-mono text-sm text-gray-400">Running…</Text>
        </View>
      ) : null}

      {runResult ? (
        <View className="overflow-hidden rounded-lg">
          <View
            className={cn(
              "flex-row items-center justify-between px-3 py-1.5",
              runResult.exit_code === 0 ? "bg-green-900" : "bg-red-900",
            )}
          >
            <Text className="font-mono-bold text-xs tracking-wide text-gray-100 uppercase">
              {runResult.exit_code === 0 ? "Success" : "Failed"} · exit{" "}
              {runResult.exit_code}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear run output"
              hitSlop={8}
              onPress={clearOutput}
            >
              <XIcon size={13} color="#e5e7eb" />
            </Pressable>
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
        <View className="rounded-lg bg-red-950 p-3">
          <View className="mb-1 flex-row items-center justify-between">
            <Text className="font-mono-bold text-xs tracking-wide text-red-300 uppercase">
              Error
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss error"
              hitSlop={8}
              onPress={clearOutput}
            >
              <XIcon size={13} color="#fca5a5" />
            </Pressable>
          </View>
          <Text className="font-mono text-sm text-red-300" selectable>
            {runError}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
