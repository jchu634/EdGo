import { cn } from "cn";
import { ArrowClockwiseIcon, XIcon } from "phosphor-react-native";
import { useCallback, useMemo, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import {
  ComposerOverlayPortal,
  useComposerOverlay,
} from "@/src/components/composer/ComposerOverlayContext";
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

export const WEB_SNIPPET_SECTIONS: Record<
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

export const TAB_LABELS: Record<WebSnippetTab, string> = {
  preview: "Preview",
  html: "HTML",
  css: "CSS",
  js: "JS",
};

export const INLINE_PREVIEW_HEIGHT = 260;

export function computeMaxLineNumberDigits(files: WebSnippetFiles): number {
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

export function useWebSnippetConsole() {
  const [consoleEntries, setConsoleEntries] = useState<
    WebSnippetConsoleEntry[]
  >([]);
  const [consoleTruncated, setConsoleTruncated] = useState(false);
  const nextConsoleIdRef = useRef(1);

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

  return {
    consoleEntries,
    consoleTruncated,
    clearConsole,
    handleWebViewMessage,
  };
}

export interface WebSnippetConsoleOutputProps {
  entries: readonly WebSnippetConsoleEntry[];
  truncated: boolean;
  onClear: () => void;
  compact?: boolean;
}

export function WebSnippetConsoleOutput({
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

export interface WebSnippetSandboxPreviewProps {
  files: WebSnippetFiles;
  reloadNonce: number;
  crashed: boolean;
  onCrash: () => void;
  onReload: () => void;
  onMessage: (event: WebViewMessageEvent) => void;
}

export function WebSnippetSandboxPreview({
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

interface WebSnippetFullscreenPreviewProps {
  visible: boolean;
  files: WebSnippetFiles;
  reloadNonce: number;
  crashed: boolean;
  consoleEntries: readonly WebSnippetConsoleEntry[];
  consoleTruncated: boolean;
  chromeSurfaceClass: string;
  containerBgClass: string;
  closeIconColor: string;
  onReload: () => void;
  onCrash: () => void;
  onMessage: (event: WebViewMessageEvent) => void;
  onClearConsole: () => void;
  onClose: () => void;
}

export function WebSnippetFullscreenPreview({
  visible,
  files,
  reloadNonce,
  crashed,
  consoleEntries,
  consoleTruncated,
  chromeSurfaceClass,
  containerBgClass,
  closeIconColor,
  onReload,
  onCrash,
  onMessage,
  onClearConsole,
  onClose,
}: WebSnippetFullscreenPreviewProps) {
  const composerOverlay = useComposerOverlay();

  const body = (
    <View className={cn("flex-1", containerBgClass)}>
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
            onPress={onReload}
            className="flex-row items-center gap-x-1 rounded-lg bg-[#70069f] px-2.5 py-1 active:bg-purple-900"
          >
            <Text className="text-xs font-semibold text-white">Retry</Text>
            <ArrowClockwiseIcon size={12} color="white" weight="bold" />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close fullscreen web snippet preview"
            hitSlop={8}
            onPress={onClose}
            className="rounded-md p-1 active:bg-gray-200 dark:active:bg-gray-800"
          >
            <XIcon size={18} color={closeIconColor} weight="bold" />
          </Pressable>
        </View>
      </View>
      <View className="flex-1 bg-white">
        {visible && (
          <WebSnippetSandboxPreview
            files={files}
            reloadNonce={reloadNonce}
            crashed={crashed}
            onCrash={onCrash}
            onReload={onReload}
            onMessage={onMessage}
          />
        )}
      </View>
      {visible ? (
        <WebSnippetConsoleOutput
          entries={consoleEntries}
          truncated={consoleTruncated}
          onClear={onClearConsole}
          compact
        />
      ) : null}
    </View>
  );

  if (composerOverlay !== null) {
    if (!visible) return null;
    return (
      <ComposerOverlayPortal onDismiss={onClose}>{body}</ComposerOverlayPortal>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {body}
    </Modal>
  );
}
