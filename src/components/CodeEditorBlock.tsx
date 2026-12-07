import { cn } from "cn";
import { ListNumbersIcon, PlayIcon, XIcon } from "phosphor-react-native";
import type React from "react";
import { useCallback, useEffect, useRef } from "react";
import { Pressable, Text, type TextInput, View } from "react-native";
import { useUniwind } from "uniwind";
import CodeRunOutput from "@/src/components/CodeRunOutput";
import HighlightedCodeInput from "@/src/components/HighlightedCodeInput";
import { useCodeRunner } from "@/src/hooks/useCodeRunner";
import { isLangRunnable } from "@/src/lib/codeRunner";
import {
  getCodeLanguageLabel,
  normalizeCodeLanguage,
} from "@/src/lib/document/registries";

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
  const removeIconColor = isDark ? "#cbd5e1" : "#475569";

  const normalizedLang = normalizeCodeLanguage(language);
  const resolvedLang = normalizedLang || "txt";
  const langRunnable = isLangRunnable(resolvedLang);

  const latestCodeRef = useRef(initialCode);
  useEffect(() => {
    latestCodeRef.current = initialCode;
  }, [initialCode]);
  const getCode = useCallback(() => latestCodeRef.current, []);
  const { running, runResult, runError, handleRun, clearOutput } =
    useCodeRunner({
      courseId,
      getCode,
      lang: resolvedLang,
      enabled: langRunnable,
      logLabel: "Editor code run failed:",
    });

  return (
    <View className="gap-y-2">
      <View className="overflow-hidden rounded-xl border border-gray-200 bg-gray-50 dark:border-neutral-800 dark:bg-neutral-950">
        {/* Header bar matching Attachment / block chrome */}
        <View className="flex-row items-center justify-between bg-gray-50 px-3 pt-2 pb-1 dark:bg-neutral-950">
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
              className="rounded-md p-1 active:bg-gray-200 dark:active:bg-neutral-800"
            >
              <XIcon size={15} color={removeIconColor} weight="bold" />
            </Pressable>
          </View>
        </View>

        {/* Snippet options bar: Runnable + Lines */}
        <View className="flex-row items-center gap-x-2 bg-gray-50 px-3 pt-1 pb-2 dark:bg-neutral-950">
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

      <CodeRunOutput
        running={running}
        runResult={runResult}
        runError={runError}
        onClear={clearOutput}
      />
    </View>
  );
}
