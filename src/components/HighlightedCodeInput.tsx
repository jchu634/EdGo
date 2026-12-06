import type { ThemedToken } from "@shikijs/core";
import { Effect, Fiber } from "effect";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Platform,
  ScrollView,
  Text,
  TextInput,
  type TextStyle,
  View,
} from "react-native";
import { useUniwind } from "uniwind";
import { decodeFontStyle } from "@/src/lib/codeRunner";
import { ED_FONTS } from "@/src/lib/markdownTheme";
import { useOptionalHighlighter } from "@/src/providers/highlightProvider";

const CODE_FONT_SIZE = 13.5;
const CODE_LINE_HEIGHT = 20;
const CODE_PADDING = 12;
const SYNC_HIGHLIGHT_MAX_CHARS = 10_000;
// Android Fabric treats `transparent` (0x00000000) as HostPlatformColor::UndefinedColor (0),
// causing TextInput to fall back to opaque black text over the highlighted underlay.
// Non-zero RGB with alpha 0 (0x00010101) stays completely invisible while remaining defined.
const INVISIBLE_TEXT_COLOR = "rgba(1, 1, 1, 0)";

const BASE_CODE_STYLE: TextStyle = {
  fontFamily: ED_FONTS.mono,
  fontSize: CODE_FONT_SIZE,
  lineHeight: CODE_LINE_HEIGHT,
  ...(Platform.OS === "android" ? { includeFontPadding: false } : {}),
};

export interface HighlightedCodeInputProps {
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
  initialCode: string;
  language: string;
  lineNumbers?: boolean;
  /** Minimum digit width for the line-number gutter so sibling tabs stay aligned. */
  minLineNumberDigits?: number;
  editable?: boolean;
  placeholder?: string;
  minHeight?: number;
  onChangeCode?: (nextCode: string) => void;
  onFocus?: () => void;
}

export default function HighlightedCodeInput({
  inputRef,
  initialCode,
  language,
  lineNumbers = false,
  minLineNumberDigits = 2,
  editable = true,
  placeholder = "// Write code here...",
  minHeight = 64,
  onChangeCode,
  onFocus,
}: HighlightedCodeInputProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const shikiTheme = isDark ? "github-dark" : "github-light";
  const defaultTextColor = isDark ? "#f3f4f6" : "#1f2937";
  const placeholderColor = isDark ? "#6b7280" : "#9ca3af";
  const resolvedLang = language.trim() || "txt";

  const highlighter = useOptionalHighlighter();
  const [localCode, setLocalCode] = useState(initialCode);
  const lastReportedCodeRef = useRef(initialCode);

  useEffect(() => {
    if (initialCode !== lastReportedCodeRef.current) {
      lastReportedCodeRef.current = initialCode;
      setLocalCode(initialCode);
    }
  }, [initialCode]);

  const displayCode = editable ? localCode : initialCode;
  const [grammarTick, setGrammarTick] = useState(0);
  const [asyncResult, setAsyncResult] = useState<{
    code: string;
    lang: string;
    theme: string;
    tokens: ThemedToken[][] | null;
  } | null>(null);

  const ready = highlighter?.ready ?? false;
  const initError = highlighter?.error ?? null;
  const tokenize = highlighter?.tokenize;
  const tokenizeSync = highlighter?.tokenizeSync;

  // Synchronous fast path once the language grammar is loaded — prevents
  // single-frame uncolored flashes while typing.
  const syncTokens = useMemo(() => {
    void grammarTick;
    if (
      !ready ||
      initError ||
      !tokenizeSync ||
      displayCode.length === 0 ||
      displayCode.length > SYNC_HIGHLIGHT_MAX_CHARS
    ) {
      return null;
    }
    return tokenizeSync(displayCode, resolvedLang, shikiTheme);
  }, [
    ready,
    initError,
    tokenizeSync,
    displayCode,
    resolvedLang,
    shikiTheme,
    grammarTick,
  ]);

  // Async path for lazy-loading a grammar on first use or very large snippets.
  useEffect(() => {
    if (!ready || initError || !tokenize || displayCode.length === 0) return;
    if (syncTokens !== null) return;

    const program = Effect.gen(function* () {
      const tokenResult = yield* Effect.tryPromise({
        try: () => tokenize(displayCode, resolvedLang, shikiTheme),
        catch: (err) => (err instanceof Error ? err : new Error(String(err))),
      });
      setAsyncResult({
        code: displayCode,
        lang: resolvedLang,
        theme: shikiTheme,
        tokens: tokenResult,
      });
      setGrammarTick((t) => t + 1);
    });
    const fiber = Effect.runFork(program);
    return () => {
      Effect.runFork(Fiber.interrupt(fiber));
    };
  }, [
    ready,
    initError,
    tokenize,
    displayCode,
    resolvedLang,
    shikiTheme,
    syncTokens,
  ]);

  const tokens =
    syncTokens ??
    (asyncResult &&
    asyncResult.code === displayCode &&
    asyncResult.lang === resolvedLang &&
    asyncResult.theme === shikiTheme
      ? asyncResult.tokens
      : null);

  const showHighlighted = Boolean(tokens && displayCode.length > 0);
  const lineCount = Math.max(1, displayCode.split("\n").length);
  const gutterDigits = Math.max(
    2,
    minLineNumberDigits,
    String(lineCount).length,
  );
  const gutterMinWidth = gutterDigits * 9;

  return (
    <View className="flex-row">
      {lineNumbers && (
        <View
          pointerEvents="none"
          style={{
            paddingTop: CODE_PADDING,
            paddingBottom: CODE_PADDING,
            paddingLeft: 10,
            paddingRight: 8,
          }}
          className="border-r border-gray-200 dark:border-neutral-800"
        >
          {Array.from({ length: lineCount }, (_, idx) => idx + 1).map(
            (lineNumber) => (
              <Text
                key={`gutter-${lineNumber}`}
                style={[
                  BASE_CODE_STYLE,
                  { textAlign: "right", minWidth: gutterMinWidth },
                ]}
                className="text-gray-400 dark:text-gray-500"
              >
                {String(lineNumber).padStart(gutterDigits, " ")}
              </Text>
            ),
          )}
        </View>
      )}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        contentContainerStyle={{ flexGrow: 1 }}
        className="flex-1"
      >
        <View style={{ minWidth: "100%", position: "relative" }}>
          {!editable ? (
            <View
              style={{
                paddingTop: CODE_PADDING,
                paddingBottom: CODE_PADDING,
                paddingLeft: CODE_PADDING,
                paddingRight: CODE_PADDING + 24,
                minHeight,
              }}
            >
              {showHighlighted && tokens ? (
                tokens
                  .map((line, idx) => ({ lineNumber: idx + 1, line }))
                  .map(({ lineNumber, line }) => (
                    <Text
                      key={`ro-line-${lineNumber}`}
                      style={BASE_CODE_STYLE}
                      selectable
                    >
                      {line.length === 0
                        ? " "
                        : line.map((token) => (
                            <Text
                              key={`ro-tok-${lineNumber}-${token.offset}`}
                              style={{
                                color: token.color ?? defaultTextColor,
                                ...decodeFontStyle(token.fontStyle),
                              }}
                            >
                              {token.content}
                            </Text>
                          ))}
                    </Text>
                  ))
              ) : displayCode.length > 0 ? (
                <Text
                  style={[BASE_CODE_STYLE, { color: defaultTextColor }]}
                  selectable
                >
                  {displayCode}
                </Text>
              ) : (
                <Text
                  style={[
                    BASE_CODE_STYLE,
                    { color: placeholderColor, fontStyle: "italic" },
                  ]}
                >
                  {placeholder}
                </Text>
              )}
            </View>
          ) : (
            <>
              {showHighlighted && tokens && (
                <View
                  pointerEvents="none"
                  style={{
                    paddingTop: CODE_PADDING,
                    paddingBottom: CODE_PADDING,
                    paddingLeft: CODE_PADDING,
                    paddingRight: CODE_PADDING + 24,
                    minHeight,
                  }}
                >
                  {tokens
                    .map((line, idx) => ({ lineNumber: idx + 1, line }))
                    .map(({ lineNumber, line }) => (
                      <Text
                        key={`ed-line-${lineNumber}`}
                        style={BASE_CODE_STYLE}
                      >
                        {line.length === 0
                          ? " "
                          : line.map((token) => (
                              <Text
                                key={`ed-tok-${lineNumber}-${token.offset}`}
                                style={{
                                  color: token.color ?? defaultTextColor,
                                  ...decodeFontStyle(token.fontStyle),
                                }}
                              >
                                {token.content}
                              </Text>
                            ))}
                      </Text>
                    ))}
                </View>
              )}

              <TextInput
                ref={inputRef}
                multiline
                scrollEnabled={false}
                editable={editable}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                value={localCode}
                placeholder={placeholder}
                placeholderTextColor={placeholderColor}
                underlineColorAndroid="transparent"
                cursorColor={isDark ? "#c084fc" : "#70069e"}
                selectionColor={
                  isDark ? "rgba(192,132,252,0.3)" : "rgba(112,6,158,0.2)"
                }
                onFocus={onFocus}
                onChangeText={(nextCode) => {
                  lastReportedCodeRef.current = nextCode;
                  setLocalCode(nextCode);
                  onChangeCode?.(nextCode);
                }}
                style={[
                  BASE_CODE_STYLE,
                  {
                    paddingTop: CODE_PADDING,
                    paddingBottom: CODE_PADDING,
                    paddingLeft: CODE_PADDING,
                    paddingRight: CODE_PADDING,
                    minHeight,
                    color: showHighlighted
                      ? INVISIBLE_TEXT_COLOR
                      : defaultTextColor,
                    ...(showHighlighted
                      ? {
                          position: "absolute",
                          top: 0,
                          left: 0,
                          right: 0,
                          bottom: 0,
                        }
                      : {}),
                  },
                ]}
                textAlignVertical="top"
              />
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
