import type { ThemedToken } from "@shikijs/core";
import { cn } from "cn";
import { Effect, Fiber } from "effect";
import { PlayIcon } from "phosphor-react-native";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useUniwind } from "uniwind";
import CodeRunOutput from "@/src/components/CodeRunOutput";
import { useCodeRunner } from "@/src/hooks/useCodeRunner";
import { decodeFontStyle, isLangRunnable } from "@/src/lib/codeRunner";
import { getCodeLanguageLabel } from "@/src/lib/document/registries";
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
      {`${String(Number.parseInt(lineKey, 10) + 1).padStart(3, " ")} `}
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
      {line.map((token) => (
        <Text
          key={`${lineKey}-${token.offset}`}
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
  const { theme: appTheme } = useUniwind();
  const theme = appTheme === "dark" ? "github-dark" : "github-light";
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

  const getCode = useCallback(() => code, [code]);
  const { running, runResult, runError, handleRun } = useCodeRunner({
    getCode,
    lang: resolvedLang,
    enabled: canRun,
    logLabel: "Code run failed:",
  });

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
          {lang ? getCodeLanguageLabel(lang) : "Unknown Language"}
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

      <CodeRunOutput
        running={running}
        runResult={runResult}
        runError={runError}
        className="mt-2"
      />
    </View>
  );
}
