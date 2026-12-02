import { cn } from "cn";
import {
  ArrowClockwiseIcon,
  ArrowsOutSimpleIcon,
  XIcon,
} from "phosphor-react-native";
import type React from "react";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  type TextInput,
  View,
} from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { useUniwind } from "uniwind";
import HighlightedCodeInput from "@/src/components/HighlightedCodeInput";
import {
  buildWebSnippetHostHtml,
  isAllowedWebSnippetNavigationUrl,
  MAX_CONSOLE_ENTRIES,
  parseWebSnippetConsoleMessage,
  type WebSnippetConsoleEntry,
  type WebSnippetFiles,
  type WebSnippetTab,
} from "@/src/lib/webSnippetSandbox";

export type WebSnippetSection = "html" | "css" | "js";
export type { WebSnippetTab };

const WEB_SNIPPET_SECTIONS: Record<
  WebSnippetSection,
  {
    key: WebSnippetSection;
    label: string;
    placeholder: string;
    emptyLabel: string;
  }
> = {
  html: {
    key: "html",
    label: "HTML",
    placeholder: "<!-- Write HTML here... -->",
    emptyLabel: "No HTML",
  },
  css: {
    key: "css",
    label: "CSS",
    placeholder: "/* Write CSS here... */",
    emptyLabel: "No CSS",
  },
  js: {
    key: "js",
    label: "JS",
    placeholder: "// Write JavaScript here...",
    emptyLabel: "No JavaScript",
  },
};

const TAB_LABELS: Record<WebSnippetTab, string> = {
  preview: "Preview",
  html: "HTML",
  css: "CSS",
  js: "JS",
};

const READONLY_TABS: readonly WebSnippetTab[] = [
  "preview",
  "html",
  "css",
  "js",
];

const EDITOR_TABS: readonly WebSnippetTab[] = ["html", "css", "js", "preview"];

const INLINE_PREVIEW_HEIGHT = 260;

function computeMaxLineNumberDigits(files: WebSnippetFiles): number {
  const maxLines = Math.max(
    1,
    files.html.split("\n").length,
    files.css.split("\n").length,
    files.js.split("\n").length,
  );
  return Math.max(2, String(maxLines).length);
}

// Allow all origins through react-native-webview's internal whitelist check so
// it NEVER falls back to Linking.openURL(); every navigation is instead gated
// exclusively by `onShouldStartLoadWithRequest`.
const WEBVIEW_ORIGIN_WHITELIST = ["*"];

interface WebSnippetConsoleOutputProps {
  entries: readonly WebSnippetConsoleEntry[];
  truncated: boolean;
  onClear: () => void;
  compact?: boolean;
}

function WebSnippetConsoleOutput({
  entries,
  truncated,
  onClear,
  compact = false,
}: WebSnippetConsoleOutputProps) {
  if (entries.length === 0) return null;

  const hasError = entries.some((e) => e.level === "error");
  const hasWarn = !hasError && entries.some((e) => e.level === "warn");
  const headerBgColor = hasError ? "#7f1d1d" : hasWarn ? "#78350f" : "#581c87";

  return (
    <View
      className={cn(
        "overflow-hidden",
        compact
          ? "border-t border-gray-700"
          : "rounded-lg border border-slate-300 dark:border-gray-700",
      )}
    >
      <View
        className={cn(
          "flex-row items-center justify-between px-3 py-1.5",
          hasError ? "bg-red-900" : hasWarn ? "bg-amber-900" : "bg-purple-900",
        )}
        style={{ backgroundColor: headerBgColor }}
      >
        <Text className="font-mono-bold text-xs tracking-wide text-gray-100 uppercase">
          Console · {entries.length}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear console output"
          hitSlop={8}
          onPress={onClear}
        >
          <XIcon size={13} color="#e5e7eb" />
        </Pressable>
      </View>
      <ScrollView
        nestedScrollEnabled
        style={{ maxHeight: compact ? 150 : 180 }}
        className="bg-gray-900"
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ padding: 12 }}
        >
          <View className="gap-y-0.5">
            {entries.map((entry) => (
              <Text
                key={entry.id}
                selectable
                className={cn(
                  "font-mono text-sm",
                  entry.level === "error"
                    ? "text-red-400"
                    : entry.level === "warn"
                      ? "text-amber-300"
                      : "text-gray-100",
                )}
              >
                {entry.text || " "}
              </Text>
            ))}
            {truncated ? (
              <Text className="font-mono text-xs text-gray-400 italic">
                Output truncated at {MAX_CONSOLE_ENTRIES} entries.
              </Text>
            ) : null}
          </View>
        </ScrollView>
      </ScrollView>
    </View>
  );
}

interface WebSnippetSandboxPreviewProps {
  files: WebSnippetFiles;
  reloadNonce: number;
  crashed: boolean;
  onCrash: () => void;
  onReload: () => void;
  onMessage: (event: WebViewMessageEvent) => void;
}

function WebSnippetSandboxPreview({
  files,
  reloadNonce,
  crashed,
  onCrash,
  onReload,
  onMessage,
}: WebSnippetSandboxPreviewProps) {
  const hostHtml = useMemo(() => buildWebSnippetHostHtml(files), [files]);

  if (crashed) {
    return (
      <View className="flex-1 items-center justify-center bg-gray-50 px-4 dark:bg-gray-900">
        <Text className="font-display-medium text-sm text-gray-600 dark:text-slate-300">
          Web snippet preview stopped.
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Reload stopped preview"
          onPress={onReload}
          className="mt-3 rounded-lg bg-[#70069e] px-3.5 py-2 active:opacity-80"
        >
          <Text className="font-display-semibold text-xs text-white">
            Reload preview
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <WebView
      key={reloadNonce}
      source={{ html: hostHtml, baseUrl: "about:blank" }}
      originWhitelist={WEBVIEW_ORIGIN_WHITELIST}
      onShouldStartLoadWithRequest={(req) =>
        isAllowedWebSnippetNavigationUrl(req.url)
      }
      onMessage={onMessage}
      javaScriptEnabled
      javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows={false}
      incognito
      useSharedProcessPool={false}
      sharedCookiesEnabled={false}
      thirdPartyCookiesEnabled={false}
      domStorageEnabled={false}
      cacheEnabled={false}
      mixedContentMode="never"
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      geolocationEnabled={false}
      mediaCapturePermissionGrantType="deny"
      allowsLinkPreview={false}
      allowsBackForwardNavigationGestures={false}
      allowsInlineMediaPlayback={false}
      mediaPlaybackRequiresUserAction
      nestedScrollEnabled
      onRenderProcessGone={onCrash}
      onContentProcessDidTerminate={onCrash}
      style={{ flex: 1, backgroundColor: "#ffffff" }}
    />
  );
}

export interface WebSnippetEditorBlockProps {
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
  initialHtml: string;
  initialCss: string;
  initialJs: string;
  editable?: boolean;
  /** Renders as a read-only display card (Preview first, reader palette, no remove button). */
  readOnly?: boolean;
  /** Initial active tab. Defaults to `"preview"` in read-only mode, `"html"` in editor mode. */
  defaultTab?: WebSnippetTab;
  onChangeFiles?: (files: WebSnippetFiles) => void;
  onRemove?: () => void;
  onFocus?: () => void;
}

export default function WebSnippetEditorBlock({
  inputRef,
  initialHtml,
  initialCss,
  initialJs,
  editable = true,
  readOnly = false,
  defaultTab,
  onChangeFiles,
  onRemove,
  onFocus,
}: WebSnippetEditorBlockProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const removeIconColor = isDark ? "#cbd5e1" : "#475569";

  const canEdit = !readOnly && editable;
  const tabs = readOnly ? READONLY_TABS : EDITOR_TABS;
  const [activeTab, setActiveTab] = useState<WebSnippetTab>(
    defaultTab ?? (readOnly ? "preview" : "html"),
  );
  const [reloadNonce, setReloadNonce] = useState(0);
  const [crashed, setCrashed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [consoleEntries, setConsoleEntries] = useState<
    WebSnippetConsoleEntry[]
  >([]);
  const [consoleTruncated, setConsoleTruncated] = useState(false);
  const nextConsoleIdRef = useRef(1);

  const filesRef = useRef<WebSnippetFiles>({
    html: initialHtml,
    css: initialCss,
    js: initialJs,
  });

  const [editorGutterDigits, setEditorGutterDigits] = useState(() =>
    computeMaxLineNumberDigits({
      html: initialHtml,
      css: initialCss,
      js: initialJs,
    }),
  );

  const sharedGutterDigits = useMemo(
    () =>
      readOnly
        ? computeMaxLineNumberDigits({
            html: initialHtml,
            css: initialCss,
            js: initialJs,
          })
        : editorGutterDigits,
    [readOnly, initialHtml, initialCss, initialJs, editorGutterDigits],
  );

  // Snapshot for editable-mode previews, refreshed when entering Preview or reloading
  // so typing in code tabs does not re-render WebSnippetEditorBlock on every keystroke.
  const [editorPreviewFiles, setEditorPreviewFiles] = useState<WebSnippetFiles>(
    () => ({
      html: initialHtml,
      css: initialCss,
      js: initialJs,
    }),
  );

  const previewFiles = useMemo<WebSnippetFiles>(
    () =>
      readOnly
        ? { html: initialHtml, css: initialCss, js: initialJs }
        : editorPreviewFiles,
    [readOnly, initialHtml, initialCss, initialJs, editorPreviewFiles],
  );

  const clearConsole = useCallback(() => {
    setConsoleEntries([]);
    setConsoleTruncated(false);
  }, []);

  const handleWebViewMessage = useCallback((event: WebViewMessageEvent) => {
    const parsed = parseWebSnippetConsoleMessage(event.nativeEvent.data);
    if (!parsed) return;

    if (parsed.type === "clear") {
      setConsoleEntries([]);
      setConsoleTruncated(false);
      return;
    }

    setConsoleEntries((prev) => {
      if (prev.length >= MAX_CONSOLE_ENTRIES) {
        setConsoleTruncated(true);
        return prev;
      }
      const id = nextConsoleIdRef.current++;
      return [...prev, { id, level: parsed.level, text: parsed.text }];
    });
  }, []);

  const handleSectionChange = (
    section: WebSnippetSection,
    nextCode: string,
  ) => {
    filesRef.current = {
      ...filesRef.current,
      [section]: nextCode,
    };
    const nextDigits = computeMaxLineNumberDigits(filesRef.current);
    setEditorGutterDigits((prev) => (prev === nextDigits ? prev : nextDigits));
    onChangeFiles?.({ ...filesRef.current });
  };

  const handleSelectTab = (tab: WebSnippetTab) => {
    if (tab === "preview" && activeTab !== "preview") {
      if (!readOnly) {
        setEditorPreviewFiles({ ...filesRef.current });
      }
      clearConsole();
      setCrashed(false);
    }
    setActiveTab(tab);
  };

  const handleReloadPreview = () => {
    if (!readOnly) {
      setEditorPreviewFiles({ ...filesRef.current });
    }
    clearConsole();
    setCrashed(false);
    setReloadNonce((n) => n + 1);
  };

  const handleSetExpanded = (nextExpanded: boolean) => {
    clearConsole();
    setCrashed(false);
    setExpanded(nextExpanded);
  };

  const getCodeForSection = (section: WebSnippetSection): string => {
    if (readOnly) {
      if (section === "html") return initialHtml;
      if (section === "css") return initialCss;
      return initialJs;
    }
    return filesRef.current[section];
  };

  const activeSectionMeta =
    activeTab === "preview" ? null : WEB_SNIPPET_SECTIONS[activeTab];

  // Read-only display matches thread reader surfaces (CodeBlock / FileComponent:
  // gray-50 on light, gray-900 on dark over bg-black / gray-800 comments), whereas
  // editor mode matches CodeEditorBlock inside RichContentEditor (neutral-950).
  const cardSurfaceClass = readOnly
    ? "border-slate-300 bg-gray-50 dark:border-gray-700 dark:bg-gray-900"
    : "border-gray-200 bg-gray-50 dark:border-neutral-800 dark:bg-neutral-950";
  const chromeSurfaceClass = readOnly
    ? "border-slate-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-900"
    : "border-gray-200 bg-gray-50 dark:border-neutral-800 dark:bg-neutral-950";
  const selectedTabClass = readOnly
    ? isDark
      ? "border-gray-700 bg-gray-800"
      : "border-slate-200 bg-white"
    : isDark
      ? "border-neutral-800 bg-gray-900"
      : "border-gray-200 bg-white";
  const codePaneBgClass = readOnly
    ? isDark
      ? "bg-gray-900"
      : "bg-gray-50"
    : isDark
      ? "bg-gray-900"
      : "bg-white";

  return (
    <View className="gap-y-2">
      <View
        className={cn("overflow-hidden rounded-xl border", cardSurfaceClass)}
      >
        {/* Header bar */}
        <View
          className={cn(
            "flex-row items-center justify-between px-3 pt-2 pb-1",
            chromeSurfaceClass,
          )}
        >
          <Text className="font-display-semibold text-[11px] tracking-wide text-gray-500 uppercase dark:text-slate-400">
            Web Snippet
          </Text>
          <View className="flex-row items-center gap-x-2">
            {activeTab === "preview" && (
              <View className="flex-row items-stretch gap-x-2">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Reload web snippet preview"
                  hitSlop={4}
                  onPress={handleReloadPreview}
                  className="flex-row items-center gap-x-1 rounded-lg bg-[#70069f] px-2.5 py-1 active:bg-purple-900"
                >
                  <Text className="text-xs font-semibold text-white">
                    Retry
                  </Text>
                  <ArrowClockwiseIcon size={12} color="white" weight="bold" />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Expand web snippet preview"
                  hitSlop={4}
                  onPress={() => handleSetExpanded(true)}
                  className="items-center justify-center rounded-lg bg-[#70069f] px-2 active:bg-purple-900"
                >
                  <ArrowsOutSimpleIcon size={14} color="white" weight="bold" />
                </Pressable>
              </View>
            )}
            {!readOnly && onRemove && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove web snippet"
                hitSlop={8}
                disabled={!editable}
                onPress={onRemove}
                className="rounded-md p-1 active:bg-gray-200 dark:active:bg-neutral-800"
              >
                <XIcon size={15} color={removeIconColor} weight="bold" />
              </Pressable>
            )}
          </View>
        </View>

        {/* Preview / HTML / CSS / JS tabs */}
        <View className={cn("flex-row border-b px-2 pt-1", chromeSurfaceClass)}>
          {tabs.map((tab) => {
            const selected = activeTab === tab;
            const label = TAB_LABELS[tab];
            return (
              <Pressable
                key={tab}
                accessibilityRole="button"
                accessibilityLabel={`${label} section`}
                accessibilityState={{ selected }}
                onPress={() => handleSelectTab(tab)}
                className={cn(
                  "mr-1 items-center justify-center rounded-t-md border-x border-t px-3 py-1.5",
                  selected
                    ? selectedTabClass
                    : "border-transparent bg-transparent",
                )}
              >
                <Text
                  className={cn(
                    "font-display-semibold text-xs tracking-wide",
                    selected
                      ? "text-[#70069e] dark:text-purple-300"
                      : "text-gray-500 dark:text-slate-400",
                  )}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Active pane: Sandboxed Preview or Syntax-highlighted code */}
        {activeTab === "preview" ? (
          <View
            style={{ height: INLINE_PREVIEW_HEIGHT }}
            className="w-full bg-white"
          >
            {expanded ? (
              <View className="flex-1 items-center justify-center bg-gray-50 dark:bg-gray-900">
                <Text className="font-display text-xs text-gray-500 dark:text-slate-400">
                  Viewing preview in fullscreen…
                </Text>
              </View>
            ) : (
              <WebSnippetSandboxPreview
                files={previewFiles}
                reloadNonce={reloadNonce}
                crashed={crashed}
                onCrash={() => setCrashed(true)}
                onReload={handleReloadPreview}
                onMessage={handleWebViewMessage}
              />
            )}
          </View>
        ) : (
          activeSectionMeta && (
            <View className={codePaneBgClass}>
              <HighlightedCodeInput
                key={activeSectionMeta.key}
                inputRef={canEdit ? inputRef : undefined}
                initialCode={getCodeForSection(activeSectionMeta.key)}
                language={activeSectionMeta.key}
                lineNumbers
                minLineNumberDigits={sharedGutterDigits}
                editable={canEdit}
                placeholder={
                  readOnly
                    ? activeSectionMeta.emptyLabel
                    : activeSectionMeta.placeholder
                }
                minHeight={84}
                onFocus={canEdit ? onFocus : undefined}
                onChangeCode={
                  canEdit
                    ? (nextCode) =>
                        handleSectionChange(activeSectionMeta.key, nextCode)
                    : undefined
                }
              />
            </View>
          )
        )}
      </View>

      {/* Console output matching CodeBlock / CodeEditorBlock */}
      {activeTab === "preview" && !expanded ? (
        <WebSnippetConsoleOutput
          entries={consoleEntries}
          truncated={consoleTruncated}
          onClear={clearConsole}
        />
      ) : null}

      {/* Fullscreen sandboxed preview modal */}
      <Modal
        visible={expanded}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => handleSetExpanded(false)}
      >
        <View
          className={cn(
            "flex-1",
            readOnly
              ? "bg-white dark:bg-black"
              : "bg-white dark:bg-neutral-950",
          )}
        >
          <View
            className={cn(
              "flex-row items-center justify-between px-4 py-3",
              chromeSurfaceClass,
            )}
          >
            <Text className="font-display-semibold text-sm text-gray-800 dark:text-slate-100">
              Web Snippet Preview
            </Text>
            <View className="flex-row items-center gap-x-3">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Reload fullscreen web snippet preview"
                hitSlop={4}
                onPress={handleReloadPreview}
                className="flex-row items-center gap-x-1 rounded-lg bg-[#70069f] px-2.5 py-1 active:bg-purple-900"
              >
                <Text className="text-xs font-semibold text-white">Retry</Text>
                <ArrowClockwiseIcon size={12} color="white" weight="bold" />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close fullscreen web snippet preview"
                hitSlop={8}
                onPress={() => handleSetExpanded(false)}
                className="rounded-md p-1 active:bg-gray-200 dark:active:bg-gray-800"
              >
                <XIcon size={18} color={removeIconColor} weight="bold" />
              </Pressable>
            </View>
          </View>
          <View className="flex-1 bg-white">
            {expanded && (
              <WebSnippetSandboxPreview
                files={previewFiles}
                reloadNonce={reloadNonce}
                crashed={crashed}
                onCrash={() => setCrashed(true)}
                onReload={handleReloadPreview}
                onMessage={handleWebViewMessage}
              />
            )}
          </View>
          {expanded ? (
            <WebSnippetConsoleOutput
              entries={consoleEntries}
              truncated={consoleTruncated}
              onClear={clearConsole}
              compact
            />
          ) : null}
        </View>
      </Modal>
    </View>
  );
}
