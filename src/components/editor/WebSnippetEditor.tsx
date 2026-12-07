import { cn } from "cn";
import {
  ArrowClockwiseIcon,
  ArrowsOutSimpleIcon,
  XIcon,
} from "phosphor-react-native";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, type TextInput, View } from "react-native";
import { useUniwind } from "uniwind";
import {
  computeMaxLineNumberDigits,
  INLINE_PREVIEW_HEIGHT,
  TAB_LABELS,
  useWebSnippetConsole,
  WEB_SNIPPET_SECTIONS,
  WebSnippetConsoleOutput,
  WebSnippetFullscreenPreview,
  WebSnippetSandboxPreview,
  type WebSnippetSection,
  type WebSnippetTab,
} from "@/src/components/editor/WebSnippetShared";
import HighlightedCodeInput from "@/src/components/HighlightedCodeInput";
import type { WebSnippetFiles } from "@/src/lib/webSnippetSandbox";

const EDITOR_TABS: readonly WebSnippetTab[] = ["html", "css", "js", "preview"];

export interface WebSnippetEditorProps {
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
  html: string;
  css: string;
  js: string;
  editable?: boolean;
  defaultTab?: WebSnippetTab;
  onChangeFiles?: (files: WebSnippetFiles) => void;
  onRemove?: () => void;
  onFocus?: () => void;
}

export default function WebSnippetEditor({
  inputRef,
  html,
  css,
  js,
  editable = true,
  defaultTab = "html",
  onChangeFiles,
  onRemove,
  onFocus,
}: WebSnippetEditorProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const removeIconColor = isDark ? "#cbd5e1" : "#475569";

  const [activeTab, setActiveTab] = useState<WebSnippetTab>(defaultTab);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [crashed, setCrashed] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const {
    consoleEntries,
    consoleTruncated,
    clearConsole,
    handleWebViewMessage,
  } = useWebSnippetConsole();

  const filesRef = useRef<WebSnippetFiles>({ html, css, js });
  const [syncedFiles, setSyncedFiles] = useState<WebSnippetFiles>(() => ({
    html,
    css,
    js,
  }));
  const [editorGutterDigits, setEditorGutterDigits] = useState(() =>
    computeMaxLineNumberDigits({ html, css, js }),
  );
  const [editorPreviewFiles, setEditorPreviewFiles] = useState<WebSnippetFiles>(
    () => ({ html, css, js }),
  );

  // Sync external updates (e.g. Undo/Redo) without remounting the editor card
  // so active tab and console output stay intact.
  useEffect(() => {
    if (
      filesRef.current.html !== html ||
      filesRef.current.css !== css ||
      filesRef.current.js !== js
    ) {
      const next = { html, css, js };
      filesRef.current = next;
      setSyncedFiles(next);
      setEditorGutterDigits(computeMaxLineNumberDigits(next));
      setEditorPreviewFiles(next);
    }
  }, [html, css, js]);

  const handleSectionChange = (
    section: WebSnippetSection,
    nextCode: string,
  ) => {
    const nextFiles: WebSnippetFiles = {
      ...filesRef.current,
      [section]: nextCode,
    };
    filesRef.current = nextFiles;
    setSyncedFiles(nextFiles);
    const nextDigits = computeMaxLineNumberDigits(nextFiles);
    setEditorGutterDigits((prev) => (prev === nextDigits ? prev : nextDigits));
    onChangeFiles?.(nextFiles);
  };

  const handleSelectTab = (tab: WebSnippetTab) => {
    if (tab === "preview" && activeTab !== "preview") {
      setEditorPreviewFiles({ ...filesRef.current });
      clearConsole();
      setCrashed(false);
    }
    setActiveTab(tab);
  };

  const handleReloadPreview = () => {
    setEditorPreviewFiles({ ...filesRef.current });
    clearConsole();
    setCrashed(false);
    setReloadNonce((n) => n + 1);
  };

  const handleSetExpanded = (nextExpanded: boolean) => {
    clearConsole();
    setCrashed(false);
    setExpanded(nextExpanded);
  };

  const activeSectionMeta =
    activeTab === "preview" ? null : WEB_SNIPPET_SECTIONS[activeTab];

  const cardSurfaceClass =
    "border-gray-200 bg-gray-50 dark:border-neutral-800 dark:bg-neutral-950";
  const chromeSurfaceClass =
    "border-gray-200 bg-gray-50 dark:border-neutral-800 dark:bg-neutral-950";
  const selectedTabClass = isDark
    ? "border-neutral-800 bg-gray-900"
    : "border-gray-200 bg-white";
  const codePaneBgClass = isDark ? "bg-gray-900" : "bg-white";

  return (
    <View className="gap-y-2">
      <View
        className={cn("overflow-hidden rounded-xl border", cardSurfaceClass)}
      >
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
            {onRemove && (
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

        <View className={cn("flex-row border-b px-2 pt-1", chromeSurfaceClass)}>
          {EDITOR_TABS.map((tab) => {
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
                files={editorPreviewFiles}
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
                inputRef={editable ? inputRef : undefined}
                initialCode={syncedFiles[activeSectionMeta.key]}
                language={activeSectionMeta.key}
                lineNumbers
                minLineNumberDigits={editorGutterDigits}
                editable={editable}
                placeholder={activeSectionMeta.placeholder}
                minHeight={84}
                onFocus={editable ? onFocus : undefined}
                onChangeCode={
                  editable
                    ? (nextCode) =>
                        handleSectionChange(activeSectionMeta.key, nextCode)
                    : undefined
                }
              />
            </View>
          )
        )}
      </View>

      {activeTab === "preview" && !expanded ? (
        <WebSnippetConsoleOutput
          entries={consoleEntries}
          truncated={consoleTruncated}
          onClear={clearConsole}
        />
      ) : null}

      <WebSnippetFullscreenPreview
        visible={expanded}
        files={editorPreviewFiles}
        reloadNonce={reloadNonce}
        crashed={crashed}
        consoleEntries={consoleEntries}
        consoleTruncated={consoleTruncated}
        chromeSurfaceClass={chromeSurfaceClass}
        containerBgClass="bg-white dark:bg-neutral-950"
        closeIconColor={removeIconColor}
        onReload={handleReloadPreview}
        onCrash={() => setCrashed(true)}
        onMessage={handleWebViewMessage}
        onClearConsole={clearConsole}
        onClose={() => handleSetExpanded(false)}
      />
    </View>
  );
}
