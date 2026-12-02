import {
  ArrowUUpLeftIcon,
  ArrowUUpRightIcon,
  BrowserIcon,
  CheckCircleIcon,
  CheckIcon,
  CodeBlockIcon,
  CodeIcon,
  EyeSlashIcon,
  FunctionIcon,
  InfoIcon,
  LinkIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  PencilSimpleIcon,
  QuotesIcon,
  TextBIcon,
  TextHOneIcon,
  TextHTwoIcon,
  TextItalicIcon,
  TextUnderlineIcon,
  TrashIcon,
  VideoCameraIcon,
  WarningIcon,
  WarningOctagonIcon,
  XIcon,
} from "phosphor-react-native";
import type React from "react";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Keyboard,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import {
  EnrichedMarkdownText,
  EnrichedMarkdownTextInput,
  type EnrichedMarkdownTextInputInstance,
  type LatexErrorEvent,
  type MarkdownStyle,
  type StyleState,
} from "react-native-enriched-markdown";
import { useUniwind } from "uniwind";
import CodeEditorBlock from "@/src/components/CodeEditorBlock";
import ContentImage from "@/src/components/ContentImage";
import { Dialog, DialogButton } from "@/src/components/Dialog";
import FileComponent from "@/src/components/FileComponent";
import {
  InlineDropdownMenu,
  type InlineDropdownOption,
} from "@/src/components/InlineDropdown";
import MarkdownContent from "@/src/components/MarkdownContent";
import VideoComponent from "@/src/components/VideoComponent";
import WebSnippetComponent from "@/src/components/WebSnippetComponent";
import WebSnippetEditorBlock from "@/src/components/WebSnippetEditorBlock";
import { isLangRunnable } from "@/src/lib/codeRunner";
import {
  type EdCalloutType,
  markdownToEdXml,
  parseEdXmlToAst,
} from "@/src/lib/edDocument";
import {
  CALLOUT_LABELS,
  CODE_LANGUAGE_OPTIONS,
  createBlockId,
  type EditorBlock,
  fromInputMarkdown,
  isLikelyBrokenLatex,
  normalizeCodeLanguage,
  parseMarkdownToEditorBlocks,
  sanitizeUrl,
  sanitizeVideoUrl,
  serializeEditorBlocksToMarkdown,
  toInputMarkdown,
} from "@/src/lib/editorBlocks";
import {
  ED_FONTS,
  getEditorMarkdownStyle,
  getEditorTextStyle,
  getMarkdownPalette,
  getReaderMarkdownStyle,
  READER_MD4C_FLAGS,
} from "@/src/lib/markdownTheme";
import { formatLatexForMarkdown } from "@/src/lib/readerMarkdown";
import type { XmlElementNode } from "@/src/lib/renderXML";

const QUICK_MATH_SNIPPETS: { label: string; insert: string }[] = [
  { label: "a/b", insert: "\\frac{}{}" },
  { label: "x²", insert: "^2" },
  { label: "xᵢ", insert: "_{i}" },
  { label: "√", insert: "\\sqrt{}" },
  { label: "∑", insert: "\\sum_{i=1}^{n} " },
  { label: "∫", insert: "\\int_{a}^{b} " },
  { label: "α", insert: "\\alpha" },
  { label: "β", insert: "\\beta" },
  { label: "≤", insert: "\\le " },
  { label: "≥", insert: "\\ge " },
  { label: "≠", insert: "\\neq " },
];

const MARKDOWN_SHORTCUTS = {
  heading: true,
  unorderedList: true,
  orderedList: true,
} as const;

export interface ActiveFormats {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  code: boolean;
  link: boolean;
  linkDestination: string;
  heading: boolean;
  headingLevel: number | null;
  bullet: boolean;
  numbered: boolean;
  quote: boolean;
  codeblock: boolean;
  websnippet: boolean;
  callout: boolean;
  calloutType: EdCalloutType | null;
  spoiler: boolean;
}

export const EMPTY_ACTIVE_FORMATS: ActiveFormats = {
  bold: false,
  italic: false,
  underline: false,
  code: false,
  link: false,
  linkDestination: "",
  heading: false,
  headingLevel: null,
  bullet: false,
  numbered: false,
  quote: false,
  codeblock: false,
  websnippet: false,
  callout: false,
  calloutType: null,
  spoiler: false,
};

function areActiveFormatsEqual(a: ActiveFormats, b: ActiveFormats): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.code === b.code &&
    a.link === b.link &&
    a.linkDestination === b.linkDestination &&
    a.heading === b.heading &&
    a.headingLevel === b.headingLevel &&
    a.bullet === b.bullet &&
    a.numbered === b.numbered &&
    a.quote === b.quote &&
    a.codeblock === b.codeblock &&
    a.websnippet === b.websnippet &&
    a.callout === b.callout &&
    a.calloutType === b.calloutType &&
    a.spoiler === b.spoiler
  );
}

export interface RichContentEditorHandle {
  applyToolbarAction: (actionId: string) => void;
  focus: () => void;
}

interface ToolbarAction {
  id: string;
  label: string;
  isActive?: (formats: ActiveFormats) => boolean;
  icon: (color: string) => React.ReactNode;
}

type ToolbarItem = ToolbarAction | { id: string; separator: true };

// Row 1: Text & paragraph formatting actions
const TOP_TOOLBAR_ACTIONS: ToolbarAction[] = [
  {
    id: "bold",
    label: "Bold",
    isActive: (f) => f.bold,
    icon: (color) => <TextBIcon size={17} color={color} weight="bold" />,
  },
  {
    id: "italic",
    label: "Italic",
    isActive: (f) => f.italic,
    icon: (color) => <TextItalicIcon size={17} color={color} />,
  },
  {
    id: "underline",
    label: "Underline",
    isActive: (f) => f.underline,
    icon: (color) => <TextUnderlineIcon size={17} color={color} />,
  },
  {
    id: "spoiler",
    label: "Spoiler",
    isActive: (f) => f.spoiler,
    icon: (color) => <EyeSlashIcon size={17} color={color} />,
  },
  {
    id: "code",
    label: "Inline code",
    isActive: (f) => f.code,
    icon: (color) => <CodeIcon size={17} color={color} />,
  },
  {
    id: "heading1",
    label: "Heading 1",
    isActive: (f) => f.heading && f.headingLevel === 1,
    icon: (color) => <TextHOneIcon size={17} color={color} />,
  },
  {
    id: "heading2",
    label: "Heading 2",
    isActive: (f) => f.heading && f.headingLevel === 2,
    icon: (color) => <TextHTwoIcon size={17} color={color} />,
  },
  {
    id: "bullet",
    label: "Bullet list",
    isActive: (f) => f.bullet,
    icon: (color) => <ListBulletsIcon size={17} color={color} />,
  },
  {
    id: "numbered",
    label: "Numbered list",
    isActive: (f) => f.numbered,
    icon: (color) => <ListNumbersIcon size={17} color={color} />,
  },
  {
    id: "quote",
    label: "Blockquote",
    isActive: (f) => f.quote,
    icon: (color) => <QuotesIcon size={17} color={color} />,
  },
  {
    id: "callout",
    label: "Callout",
    isActive: (f) => f.callout,
    icon: (color) => <InfoIcon size={17} color={color} />,
  },
];

// Row 2: Block embeds, separator, and link/LaTeX/video insert actions
const BOTTOM_TOOLBAR_ITEMS: ToolbarItem[] = [
  {
    id: "codeblock",
    label: "Code block",
    isActive: (f) => f.codeblock,
    icon: (color) => <CodeBlockIcon size={17} color={color} />,
  },
  {
    id: "websnippet",
    label: "Web snippet",
    isActive: (f) => f.websnippet,
    icon: (color) => <BrowserIcon size={17} color={color} />,
  },
  {
    id: "separator-blocks-inserts",
    separator: true,
  },
  {
    id: "link",
    label: "Insert link",
    isActive: (f) => f.link,
    icon: (color) => <LinkIcon size={17} color={color} />,
  },
  {
    id: "math",
    label: "LaTeX equation",
    icon: (color) => <FunctionIcon size={17} color={color} />,
  },
  {
    id: "video",
    label: "Insert video",
    icon: (color) => <VideoCameraIcon size={17} color={color} />,
  },
];

const SPLIT_VIEW_MIN_WIDTH = 720;

export type EditorViewMode = "preview" | "raw" | "both";

export interface RichContentToolbarProps {
  activeFormats?: ActiveFormats;
  onToolbarAction: (actionId: string) => void;
  viewMode?: EditorViewMode;
  onChangeViewMode?: (mode: EditorViewMode) => void;
  experimentalWysiwyg?: boolean;
  allowSplitView?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  editable?: boolean;
}

export function RichContentToolbar({
  activeFormats = EMPTY_ACTIVE_FORMATS,
  onToolbarAction,
  viewMode = "raw",
  onChangeViewMode,
  experimentalWysiwyg = false,
  allowSplitView,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  editable = true,
}: RichContentToolbarProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const iconColor = isDark ? "#e2e8f0" : "#374151";
  const { width: windowWidth } = useWindowDimensions();

  const canSplitView =
    !experimentalWysiwyg &&
    (allowSplitView ?? windowWidth >= SPLIT_VIEW_MIN_WIDTH);
  const effectiveViewMode: EditorViewMode =
    viewMode === "both" && !canSplitView ? "raw" : viewMode;
  const isReadOnlyPreview =
    !experimentalWysiwyg && effectiveViewMode === "preview";
  const actionsEditable = editable && !isReadOnlyPreview;
  const undoEnabled = actionsEditable && canUndo;
  const redoEnabled = actionsEditable && canRedo;
  const modeOptions: readonly {
    mode: EditorViewMode;
    label: string;
    a11yLabel: string;
  }[] = experimentalWysiwyg
    ? [
        { mode: "preview", label: "Preview", a11yLabel: "Preview mode" },
        { mode: "raw", label: "Raw", a11yLabel: "Raw mode" },
      ]
    : canSplitView
      ? [
          { mode: "raw", label: "Edit", a11yLabel: "Edit mode" },
          { mode: "both", label: "Both", a11yLabel: "Both mode" },
          { mode: "preview", label: "Preview", a11yLabel: "Preview mode" },
        ]
      : [
          { mode: "raw", label: "Edit", a11yLabel: "Edit mode" },
          { mode: "preview", label: "Preview", a11yLabel: "Preview mode" },
        ];

  return (
    <View className="border-y border-gray-200 bg-white/95 dark:border-neutral-800 dark:bg-neutral-950">
      {/* Row 1: Text & paragraph formatting */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        contentContainerStyle={{
          paddingHorizontal: 12,
          paddingTop: 6,
          paddingBottom: 4,
          gap: 6,
        }}
      >
        {TOP_TOOLBAR_ACTIONS.map((action) => {
          const active =
            actionsEditable && Boolean(action.isActive?.(activeFormats));
          return (
            <Pressable
              key={action.id}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              accessibilityState={{
                selected: active,
                disabled: !actionsEditable,
              }}
              disabled={!actionsEditable}
              onPress={() => onToolbarAction(action.id)}
              className={`size-9 items-center justify-center rounded-lg border ${
                active
                  ? "border-[#70069e] bg-[#70069e]"
                  : "border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950"
              } ${actionsEditable ? "" : "opacity-40"}`}
            >
              {action.icon(active ? "#ffffff" : iconColor)}
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Row 2: Block embeds, separator, and link/LaTeX/video on left; Edit / Preview toggle + Undo/Redo pinned on right */}
      <View className="flex-row items-center border-t border-gray-100 dark:border-neutral-900">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          className="flex-1"
          contentContainerStyle={{
            paddingHorizontal: 12,
            paddingTop: 4,
            paddingBottom: 6,
            gap: 6,
            alignItems: "center",
          }}
        >
          {BOTTOM_TOOLBAR_ITEMS.map((item) => {
            if ("separator" in item) {
              return (
                <View
                  key={item.id}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                  className="mx-0.5 h-6 w-px bg-gray-300 dark:bg-neutral-700"
                />
              );
            }
            const active =
              actionsEditable && Boolean(item.isActive?.(activeFormats));
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                accessibilityState={{
                  selected: active,
                  disabled: !actionsEditable,
                }}
                disabled={!actionsEditable}
                onPress={() => onToolbarAction(item.id)}
                className={`size-9 items-center justify-center rounded-lg border ${
                  active
                    ? "border-[#70069e] bg-[#70069e]"
                    : "border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950"
                } ${actionsEditable ? "" : "opacity-40"}`}
              >
                {item.icon(active ? "#ffffff" : iconColor)}
              </Pressable>
            );
          })}
        </ScrollView>

        {(onChangeViewMode || onUndo || onRedo) && (
          <View className="flex-row items-center gap-x-1.5 border-l border-gray-200 pt-1 pr-3 pb-1.5 pl-2 dark:border-neutral-800">
            {onChangeViewMode && (
              <View className="h-9 flex-row items-center rounded-lg border border-gray-300 bg-gray-100 p-0.5 dark:border-neutral-700 dark:bg-neutral-900">
                {modeOptions.map(({ mode, label, a11yLabel }) => {
                  const selected = effectiveViewMode === mode;
                  return (
                    <Pressable
                      key={mode}
                      accessibilityRole="button"
                      accessibilityLabel={a11yLabel}
                      accessibilityState={{ selected, disabled: !editable }}
                      disabled={!editable}
                      onPress={() => onChangeViewMode(mode)}
                      className={`h-full items-center justify-center rounded-md px-2 ${
                        selected
                          ? "bg-[#70069e]"
                          : "bg-transparent active:bg-gray-200 dark:active:bg-neutral-800"
                      }`}
                    >
                      <Text
                        className={`font-display-semibold text-center text-xs leading-3.5 ${
                          selected
                            ? "text-white"
                            : "text-gray-600 dark:text-slate-300"
                        }`}
                        style={{ includeFontPadding: false }}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {onUndo && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Undo"
                accessibilityState={{ disabled: !undoEnabled }}
                disabled={!undoEnabled}
                onPress={onUndo}
                className={`size-9 items-center justify-center rounded-lg border border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950 ${
                  undoEnabled ? "" : "opacity-35"
                }`}
              >
                <ArrowUUpLeftIcon size={16} color={iconColor} />
              </Pressable>
            )}
            {onRedo && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Redo"
                accessibilityState={{ disabled: !redoEnabled }}
                disabled={!redoEnabled}
                onPress={onRedo}
                className={`size-9 items-center justify-center rounded-lg border border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950 ${
                  redoEnabled ? "" : "opacity-35"
                }`}
              >
                <ArrowUUpRightIcon size={16} color={iconColor} />
              </Pressable>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

interface LinkModalState {
  targetBlockId: string;
  text: string;
  href: string;
  isEdit: boolean;
  error: string | null;
}

interface VideoModalState {
  targetBlockId: string | null;
  editVideoBlockId: string | null;
  src: string;
  error: string | null;
}

interface MathModalState {
  targetBlockId: string | null;
  editMathBlockId: string | null;
  latex: string;
}

interface LangModalState {
  blockId: string;
  currentLang: string;
  query: string;
}

const CALLOUT_DROPDOWN_OPTIONS: InlineDropdownOption<EdCalloutType>[] = [
  {
    value: "info",
    label: CALLOUT_LABELS.info,
    icon: () => <InfoIcon size={15} color="#2563eb" weight="bold" />,
  },
  {
    value: "warning",
    label: CALLOUT_LABELS.warning,
    icon: () => <WarningIcon size={15} color="#d97706" weight="bold" />,
  },
  {
    value: "success",
    label: CALLOUT_LABELS.success,
    icon: () => <CheckCircleIcon size={15} color="#059669" weight="bold" />,
  },
  {
    value: "error",
    label: CALLOUT_LABELS.error,
    icon: () => <WarningOctagonIcon size={15} color="#dc2626" weight="bold" />,
  },
];

// Cache LaTeX expressions that RaTeX failed to parse so returning to a broken
// expression never flashes EnrichedMarkdownText's `$$...$$` fallback text
// (Android's EnrichedMarkdown deduplicates reportedLatexErrors per view).
const failedLatexCache = new Map<string, string>();
const MAX_FAILED_LATEX_CACHE = 200;

function recordFailedLatex(source: string, message?: string) {
  if (failedLatexCache.size >= MAX_FAILED_LATEX_CACHE) {
    const oldest = failedLatexCache.keys().next().value;
    if (oldest !== undefined) failedLatexCache.delete(oldest);
  }
  failedLatexCache.set(source, message || "Invalid LaTeX syntax");
}

function LatexPreview({
  latex,
  markdownStyle,
  showHint = false,
  fullWidth = false,
}: {
  latex: string;
  markdownStyle: MarkdownStyle;
  showHint?: boolean;
  fullWidth?: boolean;
}) {
  const cleaned = useMemo(() => formatLatexForMarkdown(latex), [latex]);
  const [failedEntry, setFailedEntry] = useState<{
    source: string;
    message?: string;
  } | null>(null);

  const handleLatexError = useCallback((event: LatexErrorEvent) => {
    const src = event.source.trim();
    if (!src) return;
    recordFailedLatex(src, event.message);
    setFailedEntry({ source: src, message: event.message });
  }, []);

  if (!cleaned) {
    return (
      <Text className="font-display text-xs text-gray-400 italic dark:text-neutral-500">
        Live equation preview will appear here
      </Text>
    );
  }

  const isBroken =
    isLikelyBrokenLatex(cleaned) ||
    failedLatexCache.has(cleaned) ||
    failedEntry?.source === cleaned;

  if (isBroken) {
    return (
      <View className="w-full items-center gap-y-1">
        <Text className="font-mono text-sm text-amber-800 dark:text-amber-200">
          {cleaned}
        </Text>
        {showHint && (
          <Text className="font-display text-[11px] text-amber-700/80 dark:text-amber-300/80">
            Incomplete or invalid LaTeX syntax
          </Text>
        )}
      </View>
    );
  }

  return (
    <EnrichedMarkdownText
      markdown={`$$${cleaned}$$`}
      flavor="github"
      markdownStyle={markdownStyle}
      md4cFlags={READER_MD4C_FLAGS}
      containerStyle={fullWidth ? { width: "100%" } : undefined}
      onLatexError={handleLatexError}
      selectable={false}
    />
  );
}

function getCalloutVisuals(calloutType: EdCalloutType) {
  switch (calloutType) {
    case "success":
      return {
        containerClass: "bg-emerald-50 dark:bg-emerald-950",
        edgeClass: "bg-emerald-600 dark:bg-emerald-500",
        badgeClass: "bg-emerald-600 dark:bg-emerald-500",
        Icon: CheckCircleIcon,
      };
    case "warning":
      return {
        containerClass: "bg-amber-50 dark:bg-amber-950",
        edgeClass: "bg-amber-600 dark:bg-amber-500",
        badgeClass: "bg-amber-600 dark:bg-amber-500",
        Icon: WarningIcon,
      };
    case "error":
      return {
        containerClass: "bg-red-50 dark:bg-red-950",
        edgeClass: "bg-red-600 dark:bg-red-500",
        badgeClass: "bg-red-600 dark:bg-red-500",
        Icon: WarningOctagonIcon,
      };
    default:
      return {
        containerClass: "bg-blue-50 dark:bg-blue-950",
        edgeClass: "bg-blue-600 dark:bg-blue-500",
        badgeClass: "bg-blue-600 dark:bg-blue-500",
        Icon: InfoIcon,
      };
  }
}

function findFirstElementByTag(
  node: XmlElementNode,
  tag: string,
): XmlElementNode | null {
  if (node.tag === tag) return node;
  for (const child of node.children) {
    if (child.type === "element") {
      const found = findFirstElementByTag(child, tag);
      if (found) return found;
    }
  }
  return null;
}

function PreservedAttachmentPreview({ rawXml }: { rawXml: string }) {
  const ast = useMemo(() => parseEdXmlToAst(rawXml), [rawXml]);
  const mediaNode = useMemo(() => {
    if (!ast) return null;
    if (ast.tag === "document") {
      return (
        ast.children.find((c): c is XmlElementNode => c.type === "element") ??
        null
      );
    }
    return ast;
  }, [ast]);

  if (!mediaNode) {
    return (
      <Text className="font-display text-xs text-gray-600 dark:text-neutral-300">
        Preserved attachment
      </Text>
    );
  }

  const imgNode = findFirstElementByTag(mediaNode, "image");
  if (imgNode?.attrs.src) {
    const w = Number(imgNode.attrs.width);
    const h = Number(imgNode.attrs.height);
    const ratio =
      Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0 ? w / h : 1;
    return <ContentImage uri={imgNode.attrs.src} aspectRatio={ratio} />;
  }

  const fileNode = findFirstElementByTag(mediaNode, "file");
  if (fileNode) {
    return <FileComponent node={fileNode} />;
  }

  const videoNode = findFirstElementByTag(mediaNode, "video");
  if (videoNode) {
    return <VideoComponent node={videoNode} />;
  }

  const webSnippetNode = findFirstElementByTag(mediaNode, "web-snippet");
  if (webSnippetNode) {
    return <WebSnippetComponent node={webSnippetNode} />;
  }

  return (
    <Text className="font-display text-xs text-gray-600 dark:text-neutral-300">
      Preserved {mediaNode.tag} attachment
    </Text>
  );
}

function mergeAdjacentRichBlocks(
  blocks: EditorBlock[],
  trackedId?: string,
): { blocks: EditorBlock[]; trackedId: string | undefined } {
  const merged: EditorBlock[] = [];
  let resolvedTrackedId = trackedId;
  for (const block of blocks) {
    const prev = merged[merged.length - 1];
    if (block.kind === "rich" && prev?.kind === "rich") {
      const combined = [prev.markdown, block.markdown]
        .filter((s) => s.length > 0)
        .join("\n\n");
      merged[merged.length - 1] = { ...prev, markdown: combined };
      if (block.id === resolvedTrackedId) {
        resolvedTrackedId = prev.id;
      }
    } else {
      merged.push(block);
    }
  }
  if (merged.length === 0) {
    const fallback: EditorBlock = {
      id: createBlockId("rich"),
      kind: "rich",
      markdown: "",
    };
    return { blocks: [fallback], trackedId: fallback.id };
  }
  return { blocks: merged, trackedId: resolvedTrackedId };
}

function scheduleNextFrame(cb: () => void): () => void {
  const raf = globalThis.requestAnimationFrame;
  if (typeof raf === "function") {
    const id = raf(cb);
    return () => {
      globalThis.cancelAnimationFrame?.(id);
    };
  }
  const st = globalThis.setTimeout;
  if (typeof st === "function") {
    const timer = st(cb, 0);
    return () => globalThis.clearTimeout?.(timer);
  }
  cb();
  return () => {};
}

function ensureTrailingRichBlock(blocks: EditorBlock[]): EditorBlock[] {
  const last = blocks[blocks.length - 1];
  if (last?.kind !== "rich") {
    return [
      ...blocks,
      { id: createBlockId("rich"), kind: "rich", markdown: "" },
    ];
  }
  return blocks;
}

function insertBlockAtActive(
  current: EditorBlock[],
  idx: number,
  newBlock: EditorBlock,
): EditorBlock[] {
  const active = current[idx];
  let nextBlocks: EditorBlock[];
  if (active?.kind === "rich" && active.markdown.trim().length === 0) {
    if (idx === current.length - 1) {
      // Keep the trailing empty rich block mounted so unmounting the focused
      // TextInput doesn't dismiss the keyboard or jump the scroll position.
      nextBlocks = [...current.slice(0, idx), newBlock, current[idx]];
    } else {
      nextBlocks = current.map((b, i) => (i === idx ? newBlock : b));
    }
  } else {
    nextBlocks = [
      ...current.slice(0, idx + 1),
      newBlock,
      ...current.slice(idx + 1),
    ];
  }
  return ensureTrailingRichBlock(nextBlocks);
}

function styleStateToActiveFormats(
  state: StyleState,
  block: EditorBlock | undefined,
): ActiveFormats {
  return {
    bold: state.bold.isActive,
    italic: state.italic.isActive,
    underline: state.underline.isActive,
    code: false,
    link: state.link.isActive,
    linkDestination: state.link.destination ?? "",
    heading: state.heading.isActive,
    headingLevel: state.heading.isActive ? state.heading.level : null,
    bullet: state.unorderedList.isActive,
    numbered: state.orderedList.isActive,
    quote: block?.kind === "quote",
    codeblock: block?.kind === "codeblock",
    websnippet: block?.kind === "websnippet",
    callout: block?.kind === "callout",
    calloutType: block?.kind === "callout" ? block.calloutType : null,
    spoiler: state.spoiler.isActive,
  };
}

export interface RichContentEditorProps {
  ref?: React.Ref<RichContentEditorHandle>;
  value: string;
  courseId?: number;
  viewMode?: EditorViewMode;
  onChangeViewMode?: (mode: EditorViewMode) => void;
  experimentalWysiwyg?: boolean;
  allowSplitView?: boolean;
  onChangeValue: (
    next: string,
    options?: { forceCheckpoint?: boolean },
  ) => void;
  onActiveFormatsChange?: (formats: ActiveFormats) => void;
  hideToolbar?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  placeholder?: string;
  minHeight?: number;
  autoFocus?: boolean;
  editable?: boolean;
  externalSyncVersion?: number;
}

export default function RichContentEditor({
  ref,
  value,
  courseId,
  viewMode: controlledViewMode,
  onChangeViewMode,
  experimentalWysiwyg = false,
  allowSplitView,
  onChangeValue,
  onActiveFormatsChange,
  hideToolbar = false,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  placeholder = "Write your message...",
  minHeight = 160,
  autoFocus = false,
  editable = true,
  externalSyncVersion = 0,
}: RichContentEditorProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const palette = getMarkdownPalette(isDark);
  const editorMarkdownStyle = getEditorMarkdownStyle(isDark);
  const editorTextStyle = getEditorTextStyle(isDark);
  const readerMarkdownStyle = getReaderMarkdownStyle(isDark);
  const { width: windowWidth } = useWindowDimensions();

  const canSplitView =
    !experimentalWysiwyg &&
    (allowSplitView ?? windowWidth >= SPLIT_VIEW_MIN_WIDTH);

  const [internalViewMode, setInternalViewMode] = useState<EditorViewMode>(
    () => (experimentalWysiwyg ? "preview" : canSplitView ? "both" : "raw"),
  );
  const requestedViewMode: EditorViewMode =
    controlledViewMode ?? internalViewMode;
  const activeViewMode: EditorViewMode =
    requestedViewMode === "both" && !canSplitView ? "raw" : requestedViewMode;
  const isReadOnlyPreview =
    !experimentalWysiwyg && activeViewMode === "preview";
  const isSplitView = canSplitView && activeViewMode === "both";
  const showPreviewPane = isReadOnlyPreview || isSplitView;
  const isRawInputMode = !experimentalWysiwyg || activeViewMode === "raw";
  const inputVariant = isRawInputMode ? "raw" : "wysiwyg";
  const handleViewModeChange = useCallback(
    (nextMode: EditorViewMode) => {
      if (controlledViewMode === undefined) {
        setInternalViewMode(nextMode);
      }
      onChangeViewMode?.(nextMode);
    },
    [controlledViewMode, onChangeViewMode],
  );

  const [blocks, setBlocks] = useState<EditorBlock[]>(() =>
    ensureTrailingRichBlock(parseMarkdownToEditorBlocks(value)),
  );
  // Incremented ONLY on external value changes (Undo/Redo/Draft restore/Template/mode switch)
  const [syncVersion, setSyncVersion] = useState(0);
  const [activeFormats, setActiveFormats] =
    useState<ActiveFormats>(EMPTY_ACTIVE_FORMATS);

  const [linkModal, setLinkModal] = useState<LinkModalState | null>(null);
  const [videoModal, setVideoModal] = useState<VideoModalState | null>(null);
  const [mathModal, setMathModal] = useState<MathModalState | null>(null);
  const [langModal, setLangModal] = useState<LangModalState | null>(null);
  const [openCalloutDropdownId, setOpenCalloutDropdownId] = useState<
    string | null
  >(null);

  const latestValuePropRef = useRef(value);
  latestValuePropRef.current = value;
  const lastExternalSyncVersionRef = useRef(externalSyncVersion);
  const lastSyncedMarkdownRef = useRef(value);
  const emittedMarkdownQueueRef = useRef<string[]>([]);
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const prevViewModeRef = useRef<EditorViewMode>(activeViewMode);

  const focusedBlockIdRef = useRef<string | null>(
    blocks[blocks.length - 1]?.id ?? null,
  );
  const activeFormatsRef = useRef<ActiveFormats>(EMPTY_ACTIVE_FORMATS);
  const richRefs = useRef(
    new Map<
      string,
      React.RefObject<EnrichedMarkdownTextInputInstance | null>
    >(),
  );
  const rawRefs = useRef(
    new Map<string, React.ComponentRef<typeof TextInput> | null>(),
  );
  const rawSelectionsRef = useRef(
    new Map<string, { start: number; end: number }>(),
  );
  const codeRefs = useRef(
    new Map<string, React.ComponentRef<typeof TextInput> | null>(),
  );
  const laidOutBlockIdsRef = useRef(new Set<string>());
  const pendingFocusBlockIdRef = useRef<string | null>(null);
  const cancelPendingFocusRef = useRef<(() => void) | null>(null);
  const pendingSelectionRef = useRef<{
    blockId: string;
    start: number;
    end: number;
  } | null>(null);

  const getRichRefObject = useCallback(
    (
      blockId: string,
    ): React.RefObject<EnrichedMarkdownTextInputInstance | null> => {
      let existing = richRefs.current.get(blockId);
      if (!existing) {
        existing = { current: null };
        richRefs.current.set(blockId, existing);
      }
      return existing;
    },
    [],
  );

  const getRichInstance = useCallback(
    (blockId: string): EnrichedMarkdownTextInputInstance | null =>
      richRefs.current.get(blockId)?.current ?? null,
    [],
  );

  const reportFormats = useCallback(
    (next: ActiveFormats) => {
      if (areActiveFormatsEqual(activeFormatsRef.current, next)) return;
      activeFormatsRef.current = next;
      setActiveFormats(next);
      onActiveFormatsChange?.(next);
    },
    [onActiveFormatsChange],
  );

  const emitMarkdown = useCallback(
    (nextMd: string, options?: { forceCheckpoint?: boolean }) => {
      if (nextMd === lastSyncedMarkdownRef.current) return;
      lastSyncedMarkdownRef.current = nextMd;
      if (nextMd === latestValuePropRef.current) {
        emittedMarkdownQueueRef.current.length = 0;
      } else {
        emittedMarkdownQueueRef.current.push(nextMd);
        if (emittedMarkdownQueueRef.current.length > 64) {
          emittedMarkdownQueueRef.current.shift();
        }
      }
      onChangeValue(nextMd, options);
    },
    [onChangeValue],
  );

  // Sync external value changes (Undo/Redo, category template, draft restore)
  useEffect(() => {
    const queue = emittedMarkdownQueueRef.current;
    const isForcedExternalSync =
      externalSyncVersion !== lastExternalSyncVersionRef.current;
    lastExternalSyncVersionRef.current = externalSyncVersion;

    if (isForcedExternalSync) {
      queue.length = 0;
      if (value === lastSyncedMarkdownRef.current) {
        return;
      }
    } else {
      if (value === lastSyncedMarkdownRef.current) {
        queue.length = 0;
        return;
      }
      if (queue.length > 0) {
        const matchIdx = queue.lastIndexOf(value);
        if (matchIdx !== -1) {
          queue.splice(0, matchIdx + 1);
          return;
        }
      }
      queue.length = 0;
    }
    lastSyncedMarkdownRef.current = value;
    const nextBlocks = ensureTrailingRichBlock(
      parseMarkdownToEditorBlocks(value),
    );
    laidOutBlockIdsRef.current.clear();
    setBlocks(nextBlocks);
    focusedBlockIdRef.current = nextBlocks[nextBlocks.length - 1]?.id ?? null;
    setSyncVersion((v) => v + 1);
  }, [value, externalSyncVersion]);

  // Re-parse blocks cleanly when switching between Preview and Edit/Raw modes
  useEffect(() => {
    const prevMode = prevViewModeRef.current;
    if (prevMode === activeViewMode) return;
    prevViewModeRef.current = activeViewMode;
    if (!experimentalWysiwyg && activeViewMode === "preview") {
      Keyboard.dismiss();
    }
    const wasRawOnlyOrSplit =
      !experimentalWysiwyg && (prevMode === "raw" || prevMode === "both");
    const isRawOnlyOrSplit =
      !experimentalWysiwyg &&
      (activeViewMode === "raw" || activeViewMode === "both");
    if (wasRawOnlyOrSplit && isRawOnlyOrSplit) {
      return;
    }
    const currentMd = serializeEditorBlocksToMarkdown(blocksRef.current);
    const nextBlocks = ensureTrailingRichBlock(
      parseMarkdownToEditorBlocks(currentMd),
    );
    laidOutBlockIdsRef.current.clear();
    blocksRef.current = nextBlocks;
    setBlocks(nextBlocks);
    focusedBlockIdRef.current = nextBlocks[nextBlocks.length - 1]?.id ?? null;
    setOpenCalloutDropdownId(null);
    reportFormats(EMPTY_ACTIVE_FORMATS);
    setSyncVersion((v) => v + 1);
  }, [activeViewMode, experimentalWysiwyg, reportFormats]);

  const deferredValue = useDeferredValue(value);
  const previewMarkdown = isSplitView ? deferredValue : value;

  const previewAst = useMemo(() => {
    if (!showPreviewPane) return null;
    const trimmed = previewMarkdown.trim();
    if (!trimmed) return null;
    const xml = markdownToEdXml(previewMarkdown);
    return parseEdXmlToAst(xml);
  }, [showPreviewPane, previewMarkdown]);

  const focusBlockById = useCallback(
    (targetId: string) => {
      const richInst = getRichInstance(targetId);
      if (richInst) {
        richInst.focus();
        return true;
      }
      const rawInst = rawRefs.current.get(targetId);
      if (rawInst) {
        if (!rawInst.isFocused?.()) {
          rawInst.focus();
        }
        return true;
      }
      const codeInst = codeRefs.current.get(targetId);
      if (codeInst) {
        if (!codeInst.isFocused?.()) {
          codeInst.focus();
        }
        return true;
      }
      return false;
    },
    [getRichInstance],
  );

  const scheduleFocusAfterLayout = useCallback(
    (targetId: string) => {
      cancelPendingFocusRef.current?.();
      cancelPendingFocusRef.current = scheduleNextFrame(() => {
        cancelPendingFocusRef.current = null;
        focusBlockById(targetId);
      });
    },
    [focusBlockById],
  );

  const handleBlockLayout = useCallback(
    (blockId: string) => {
      laidOutBlockIdsRef.current.add(blockId);
      if (pendingFocusBlockIdRef.current === blockId) {
        pendingFocusBlockIdRef.current = null;
        scheduleFocusAfterLayout(blockId);
      }
    },
    [scheduleFocusAfterLayout],
  );

  useEffect(() => {
    return () => {
      cancelPendingFocusRef.current?.();
      cancelPendingFocusRef.current = null;
    };
  }, []);

  // Focus an already-laid-out block if requested; freshly mounted blocks wait
  // for onLayout so Android doesn't scroll to (0, 0) before native layout.
  useEffect(() => {
    const targetId = pendingFocusBlockIdRef.current;
    if (!targetId) return;
    if (!laidOutBlockIdsRef.current.has(targetId)) return;
    pendingFocusBlockIdRef.current = null;
    scheduleFocusAfterLayout(targetId);
  });

  // Restore cursor position in-place after controlled raw formatting edits
  useEffect(() => {
    const pendingSel = pendingSelectionRef.current;
    if (!pendingSel) return;
    pendingSelectionRef.current = null;
    return scheduleNextFrame(() => {
      const rawInst = rawRefs.current.get(pendingSel.blockId);
      if (!rawInst) return;
      if (!rawInst.isFocused?.()) {
        rawInst.focus();
      }
      rawInst.setSelection?.(pendingSel.start, pendingSel.end);
    });
  });

  const commitBlocks = useCallback(
    (
      nextBlocks: EditorBlock[],
      forceCheckpoint = false,
      trackedBlockId?: string,
    ): string | undefined => {
      const { blocks: merged, trackedId } = mergeAdjacentRichBlocks(
        nextBlocks,
        trackedBlockId,
      );
      const normalized = ensureTrailingRichBlock(merged);
      blocksRef.current = normalized;
      setBlocks(normalized);
      const nextMd = serializeEditorBlocksToMarkdown(normalized);
      emitMarkdown(nextMd, { forceCheckpoint });
      return trackedId;
    },
    [emitMarkdown],
  );

  const updateBlockText = useCallback(
    (blockId: string, nextMarkdown: string, forceCheckpoint = false) => {
      const nextBlocks = blocksRef.current.map((b) => {
        if (b.id !== blockId) return b;
        if (b.kind === "rich" || b.kind === "quote" || b.kind === "callout") {
          return { ...b, markdown: nextMarkdown };
        }
        return b;
      });
      blocksRef.current = nextBlocks;
      if (isRawInputMode) {
        setBlocks(nextBlocks);
      }
      const nextMd = serializeEditorBlocksToMarkdown(nextBlocks);
      emitMarkdown(nextMd, { forceCheckpoint });
    },
    [emitMarkdown, isRawInputMode],
  );

  const getActiveBlock = useCallback((): EditorBlock => {
    const currentBlocks = blocksRef.current;
    const found = currentBlocks.find((b) => b.id === focusedBlockIdRef.current);
    return found ?? currentBlocks[currentBlocks.length - 1];
  }, []);

  const unwrapSpecialBlock = useCallback(
    (blockId: string) => {
      const current = blocksRef.current;
      const targetIdx = current.findIndex((b) => b.id === blockId);
      const target = targetIdx >= 0 ? current[targetIdx] : undefined;
      if (!target) return;

      let replacement: EditorBlock;
      if (target.kind === "quote" || target.kind === "callout") {
        replacement = {
          id: createBlockId("rich"),
          kind: "rich",
          markdown: target.markdown,
        };
      } else if (target.kind === "codeblock") {
        replacement = {
          id: createBlockId("rich"),
          kind: "rich",
          markdown: target.code,
        };
      } else {
        return;
      }

      const nextBlocks = current.map((b) =>
        b.id === blockId ? replacement : b,
      );
      laidOutBlockIdsRef.current.delete(blockId);
      const survivingId = commitBlocks(nextBlocks, true, replacement.id);
      const committed = blocksRef.current;
      const focusTarget =
        (survivingId
          ? committed.find((b) => b.id === survivingId)
          : undefined) ??
        committed.find((b) => b.id === replacement.id) ??
        committed[Math.min(targetIdx, committed.length - 1)];
      focusedBlockIdRef.current = focusTarget?.id ?? null;
      pendingFocusBlockIdRef.current = focusTarget?.id ?? null;
      if (!isRawInputMode) {
        setSyncVersion((v) => v + 1);
      }
      reportFormats({
        ...EMPTY_ACTIVE_FORMATS,
      });
    },
    [commitBlocks, isRawInputMode, reportFormats],
  );

  const removeBlock = useCallback(
    (blockId: string) => {
      setOpenCalloutDropdownId((prev) => (prev === blockId ? null : prev));
      const current = blocksRef.current;
      const removedIdx = current.findIndex((b) => b.id === blockId);
      laidOutBlockIdsRef.current.delete(blockId);
      const nextBlocks = current.filter((b) => b.id !== blockId);
      commitBlocks(nextBlocks, true);
      const committed = blocksRef.current;
      const fallbackIdx =
        removedIdx >= 0
          ? Math.min(removedIdx, committed.length - 1)
          : committed.length - 1;
      focusedBlockIdRef.current = committed[fallbackIdx]?.id ?? null;
      if (!isRawInputMode) {
        setSyncVersion((v) => v + 1);
      }
      reportFormats(EMPTY_ACTIVE_FORMATS);
    },
    [commitBlocks, isRawInputMode, reportFormats],
  );

  const insertOrToggleBlock = useCallback(
    (kind: "quote" | "callout" | "codeblock" | "websnippet") => {
      setOpenCalloutDropdownId(null);
      const current = blocksRef.current;
      const active = getActiveBlock();
      if (active.kind === kind && kind !== "websnippet") {
        unwrapSpecialBlock(active.id);
        return;
      }

      const newBlock: EditorBlock =
        kind === "quote"
          ? { id: createBlockId("quote"), kind: "quote", markdown: "" }
          : kind === "callout"
            ? {
                id: createBlockId("callout"),
                kind: "callout",
                calloutType: "info",
                markdown: "",
              }
            : kind === "websnippet"
              ? {
                  id: createBlockId("websnippet"),
                  kind: "websnippet",
                  html: "",
                  css: "",
                  js: "",
                }
              : {
                  id: createBlockId("code"),
                  kind: "codeblock",
                  language: "py",
                  code: "",
                  runnable: false,
                  lineNumbers: false,
                };

      const idx = Math.max(
        0,
        current.findIndex((b) => b.id === active.id),
      );
      const nextBlocks = insertBlockAtActive(current, idx, newBlock);
      focusedBlockIdRef.current = newBlock.id;
      pendingFocusBlockIdRef.current = newBlock.id;
      commitBlocks(nextBlocks, true);
      reportFormats({
        ...EMPTY_ACTIVE_FORMATS,
        quote: kind === "quote",
        callout: kind === "callout",
        calloutType: kind === "callout" ? "info" : null,
        codeblock: kind === "codeblock",
        websnippet: kind === "websnippet",
      });
    },
    [commitBlocks, getActiveBlock, reportFormats, unwrapSpecialBlock],
  );

  const applyRawFormat = useCallback(
    (
      blockId: string,
      transform: (
        currentText: string,
        selection: { start: number; end: number },
      ) => { nextText: string; nextCursor: number },
    ) => {
      const target = blocksRef.current.find((b) => b.id === blockId);
      if (
        !target ||
        (target.kind !== "rich" &&
          target.kind !== "quote" &&
          target.kind !== "callout")
      ) {
        return;
      }
      const sel = rawSelectionsRef.current.get(blockId) ?? {
        start: target.markdown.length,
        end: target.markdown.length,
      };
      const clampedStart = Math.max(
        0,
        Math.min(sel.start, target.markdown.length),
      );
      const clampedEnd = Math.max(
        clampedStart,
        Math.min(sel.end, target.markdown.length),
      );
      const { nextText, nextCursor } = transform(target.markdown, {
        start: clampedStart,
        end: clampedEnd,
      });
      rawSelectionsRef.current.set(blockId, {
        start: nextCursor,
        end: nextCursor,
      });
      pendingSelectionRef.current = {
        blockId,
        start: nextCursor,
        end: nextCursor,
      };
      const nextBlocks = blocksRef.current.map((b) =>
        b.id === blockId &&
        (b.kind === "rich" || b.kind === "quote" || b.kind === "callout")
          ? { ...b, markdown: nextText }
          : b,
      );
      commitBlocks(nextBlocks, true);
    },
    [commitBlocks],
  );

  const applyToolbarAction = useCallback(
    (actionId: string) => {
      if (!editable || isReadOnlyPreview) return;
      const active = getActiveBlock();
      const richInst = getRichInstance(active.id);
      const isRawTextBlock =
        isRawInputMode &&
        (active.kind === "rich" ||
          active.kind === "quote" ||
          active.kind === "callout");

      const wrapRaw = (
        before: string,
        after: string,
        placeholderText: string,
      ) =>
        applyRawFormat(active.id, (text, sel) => {
          const selected = text.slice(sel.start, sel.end);
          const inner = selected.length > 0 ? selected : placeholderText;
          const inserted = `${before}${inner}${after}`;
          return {
            nextText: text.slice(0, sel.start) + inserted + text.slice(sel.end),
            nextCursor: sel.start + inserted.length,
          };
        });

      const prefixRawLine = (prefix: string, placeholderText: string) =>
        applyRawFormat(active.id, (text, sel) => {
          const selected = text.slice(sel.start, sel.end);
          const needsNewline = sel.start > 0 && text[sel.start - 1] !== "\n";
          const lead = needsNewline ? "\n" : "";
          const inner = selected.length > 0 ? selected : placeholderText;
          const inserted = `${lead}${prefix}${inner}`;
          return {
            nextText: text.slice(0, sel.start) + inserted + text.slice(sel.end),
            nextCursor: sel.start + inserted.length,
          };
        });

      switch (actionId) {
        case "bold":
          if (isRawTextBlock) wrapRaw("**", "**", "bold");
          else richInst?.toggleBold();
          break;
        case "italic":
          if (isRawTextBlock) wrapRaw("*", "*", "italic");
          else richInst?.toggleItalic();
          break;
        case "underline":
          if (isRawTextBlock) wrapRaw("_", "_", "underlined");
          else richInst?.toggleUnderline();
          break;
        case "spoiler":
          if (isRawTextBlock) wrapRaw("||", "||", "spoiler");
          else richInst?.toggleSpoiler();
          break;
        case "heading":
        case "heading1":
          if (isRawTextBlock) prefixRawLine("# ", "Heading");
          else richInst?.toggleHeading(1);
          break;
        case "heading2":
          if (isRawTextBlock) prefixRawLine("## ", "Heading");
          else richInst?.toggleHeading(2);
          break;
        case "bullet":
          if (isRawTextBlock) prefixRawLine("- ", "Item");
          else richInst?.toggleUnorderedList();
          break;
        case "numbered":
          if (isRawTextBlock) prefixRawLine("1. ", "Item");
          else richInst?.toggleOrderedList();
          break;
        case "code":
          if (isRawTextBlock) wrapRaw("`", "`", "code");
          else richInst?.insertText("`code`");
          break;
        case "link": {
          if (!richInst && !isRawTextBlock) return;
          const isEditingLink =
            !isRawTextBlock && activeFormatsRef.current.link;
          setLinkModal({
            targetBlockId: active.id,
            text: "",
            href: isEditingLink ? activeFormatsRef.current.linkDestination : "",
            isEdit: isEditingLink,
            error: null,
          });
          break;
        }
        case "quote":
          insertOrToggleBlock("quote");
          break;
        case "callout":
          insertOrToggleBlock("callout");
          break;
        case "codeblock":
          insertOrToggleBlock("codeblock");
          break;
        case "websnippet":
          insertOrToggleBlock("websnippet");
          break;
        case "video": {
          setVideoModal({
            targetBlockId: active.id,
            editVideoBlockId: null,
            src: "",
            error: null,
          });
          break;
        }
        case "math": {
          setMathModal({
            targetBlockId: active.id,
            editMathBlockId: null,
            latex: "",
          });
          break;
        }
      }
    },
    [
      applyRawFormat,
      editable,
      getActiveBlock,
      getRichInstance,
      insertOrToggleBlock,
      isRawInputMode,
      isReadOnlyPreview,
    ],
  );

  useImperativeHandle(
    ref,
    () => ({
      applyToolbarAction,
      focus: () => {
        const active = getActiveBlock();
        const richInst = getRichInstance(active.id);
        if (richInst) {
          richInst.focus();
          return;
        }
        const rawInst = rawRefs.current.get(active.id);
        if (rawInst) {
          rawInst.focus();
          return;
        }
        codeRefs.current.get(active.id)?.focus();
      },
    }),
    [applyToolbarAction, getActiveBlock, getRichInstance],
  );

  const handleSaveLink = () => {
    if (!linkModal) return;
    let rawHref = linkModal.href.trim();
    if (
      rawHref &&
      !/^(?:https?:|mailto:)/i.test(rawHref) &&
      !rawHref.includes(" ")
    ) {
      rawHref = `https://${rawHref}`;
    }
    const safe = sanitizeUrl(rawHref);
    if (!safe) {
      setLinkModal({
        ...linkModal,
        error: "Enter a valid http://, https://, or mailto: URL.",
      });
      return;
    }

    const richInst = getRichInstance(linkModal.targetBlockId);
    if (richInst) {
      if (linkModal.isEdit) {
        richInst.setLink(safe);
      } else if (linkModal.text.trim().length > 0) {
        richInst.insertLink(linkModal.text.trim(), safe);
      } else {
        richInst.insertLink(safe, safe);
      }
    } else if (isRawInputMode) {
      const label = linkModal.text.trim() || safe;
      applyRawFormat(linkModal.targetBlockId, (text, sel) => {
        const inserted = `[${label}](${safe})`;
        return {
          nextText: text.slice(0, sel.start) + inserted + text.slice(sel.end),
          nextCursor: sel.start + inserted.length,
        };
      });
    }
    setLinkModal(null);
  };

  const handleRemoveLink = () => {
    if (!linkModal) return;
    getRichInstance(linkModal.targetBlockId)?.removeLink();
    setLinkModal(null);
  };

  const handleSaveVideo = () => {
    if (!videoModal) return;
    let rawSrc = videoModal.src.trim();
    if (rawSrc && !/^https?:\/\//i.test(rawSrc) && !rawSrc.includes(" ")) {
      rawSrc = `https://${rawSrc}`;
    }
    const safe = sanitizeVideoUrl(rawSrc);
    if (!safe) {
      setVideoModal({
        ...videoModal,
        error: "Enter a valid https:// video URL.",
      });
      return;
    }

    if (videoModal.editVideoBlockId) {
      const nextBlocks = blocksRef.current.map((b) =>
        b.id === videoModal.editVideoBlockId && b.kind === "video"
          ? { ...b, src: safe }
          : b,
      );
      commitBlocks(nextBlocks, true);
      setVideoModal(null);
      return;
    }

    const current = blocksRef.current;
    const foundIdx = current.findIndex(
      (b) => b.id === videoModal.targetBlockId,
    );
    const idx = foundIdx >= 0 ? foundIdx : current.length - 1;
    const videoBlock: EditorBlock = {
      id: createBlockId("video"),
      kind: "video",
      src: safe,
    };

    const nextBlocks = insertBlockAtActive(current, idx, videoBlock);
    commitBlocks(nextBlocks, true);
    const committed = blocksRef.current;
    const videoIdx = committed.findIndex((b) => b.id === videoBlock.id);
    const afterBlock =
      committed[videoIdx + 1] ?? committed[committed.length - 1];
    focusedBlockIdRef.current = afterBlock?.id ?? null;
    setVideoModal(null);
  };

  const handleSaveMath = () => {
    if (!mathModal) return;
    const trimmed = mathModal.latex.trim();
    if (!trimmed) {
      if (mathModal.editMathBlockId) {
        removeBlock(mathModal.editMathBlockId);
      }
      setMathModal(null);
      return;
    }

    if (mathModal.editMathBlockId) {
      const nextBlocks = blocksRef.current.map((b) =>
        b.id === mathModal.editMathBlockId && b.kind === "math"
          ? { ...b, latex: trimmed }
          : b,
      );
      commitBlocks(nextBlocks, true);
      setMathModal(null);
      return;
    }

    // Insert new math block
    const current = blocksRef.current;
    const foundIdx = current.findIndex((b) => b.id === mathModal.targetBlockId);
    const idx = foundIdx >= 0 ? foundIdx : current.length - 1;
    const mathBlock: EditorBlock = {
      id: createBlockId("math"),
      kind: "math",
      latex: trimmed,
    };

    const nextBlocks = insertBlockAtActive(current, idx, mathBlock);
    commitBlocks(nextBlocks, true);
    const committed = blocksRef.current;
    const mathIdx = committed.findIndex((b) => b.id === mathBlock.id);
    const afterBlock =
      committed[mathIdx + 1] ?? committed[committed.length - 1];
    focusedBlockIdRef.current = afterBlock?.id ?? null;
    setMathModal(null);
  };

  const filteredLanguages = useMemo(() => {
    if (!langModal) return CODE_LANGUAGE_OPTIONS;
    const q = langModal.query.trim().toLowerCase();
    if (!q) return CODE_LANGUAGE_OPTIONS;
    return CODE_LANGUAGE_OPTIONS.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.code.toLowerCase().includes(q),
    );
  }, [langModal]);

  const removeIconColor = isDark ? "#cbd5e1" : "#475569";

  return (
    <View className="overflow-hidden rounded-xl border border-gray-300 bg-white dark:border-neutral-700 dark:bg-neutral-900">
      {!hideToolbar && (
        <RichContentToolbar
          activeFormats={activeFormats}
          onToolbarAction={applyToolbarAction}
          viewMode={activeViewMode}
          onChangeViewMode={handleViewModeChange}
          experimentalWysiwyg={experimentalWysiwyg}
          allowSplitView={canSplitView}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={onUndo}
          onRedo={onRedo}
          editable={editable}
        />
      )}

      <View className={isSplitView ? "flex-row" : undefined}>
        {!isReadOnlyPreview && (
          <View
            key="editor-pane"
            className={
              isSplitView
                ? "min-w-0 flex-1 border-r border-gray-200 dark:border-neutral-800"
                : undefined
            }
          >
            {isSplitView && (
              <View
                key="editor-pane-header"
                className="border-b border-gray-200 bg-gray-50/80 px-3 py-1.5 dark:border-neutral-800 dark:bg-neutral-950/60"
              >
                <Text className="font-display-semibold text-[11px] tracking-wide text-gray-500 uppercase dark:text-neutral-400">
                  Edit
                </Text>
              </View>
            )}
            {/* Block stack (Edit/Raw = Markdown text + rich block cards; Experimental Preview = WYSIWYG) */}
            <View
              key="editor-blocks"
              className="gap-y-2 p-3"
              style={{ minHeight }}
            >
              {blocks.map((block, index) => {
                const isOnlyBlock = blocks.length === 1;

                if (block.kind === "rich") {
                  if (isRawInputMode) {
                    return (
                      <TextInput
                        key={`${block.id}-raw`}
                        ref={(inst) => {
                          if (inst) rawRefs.current.set(block.id, inst);
                          else rawRefs.current.delete(block.id);
                        }}
                        value={block.markdown}
                        placeholder={index === 0 ? placeholder : ""}
                        placeholderTextColor={palette.muted}
                        editable={editable}
                        autoFocus={autoFocus && index === 0}
                        scrollEnabled={false}
                        multiline
                        cursorColor={isDark ? "#c084fc" : "#70069e"}
                        selectionColor={
                          isDark
                            ? "rgba(192,132,252,0.3)"
                            : "rgba(112,6,158,0.2)"
                        }
                        style={{
                          fontFamily: ED_FONTS.mono,
                          fontSize: 13.5,
                          lineHeight: 20,
                          color: palette.text,
                          minHeight: isOnlyBlock
                            ? Math.max(120, minHeight - 24)
                            : 32,
                          paddingVertical: 2,
                        }}
                        textAlignVertical="top"
                        onLayout={() => handleBlockLayout(block.id)}
                        onFocus={() => {
                          focusedBlockIdRef.current = block.id;
                          setOpenCalloutDropdownId(null);
                          reportFormats(EMPTY_ACTIVE_FORMATS);
                        }}
                        onSelectionChange={(e) => {
                          rawSelectionsRef.current.set(
                            block.id,
                            e.nativeEvent.selection,
                          );
                        }}
                        onChangeText={(md) => {
                          updateBlockText(block.id, md);
                        }}
                      />
                    );
                  }
                  return (
                    <EnrichedMarkdownTextInput
                      key={`${block.id}-preview-${syncVersion}`}
                      ref={getRichRefObject(block.id)}
                      defaultValue={toInputMarkdown(block.markdown)}
                      placeholder={index === 0 ? placeholder : ""}
                      placeholderTextColor={palette.muted}
                      editable={editable}
                      autoFocus={autoFocus && index === 0}
                      scrollEnabled={false}
                      multiline
                      markdownShortcuts={MARKDOWN_SHORTCUTS}
                      markdownStyle={editorMarkdownStyle}
                      cursorColor={isDark ? "#c084fc" : "#70069e"}
                      selectionColor={
                        isDark ? "rgba(192,132,252,0.3)" : "rgba(112,6,158,0.2)"
                      }
                      style={[
                        editorTextStyle,
                        {
                          minHeight: isOnlyBlock
                            ? Math.max(120, minHeight - 24)
                            : 32,
                          paddingVertical: 2,
                        },
                      ]}
                      onLayout={() => handleBlockLayout(block.id)}
                      onFocus={() => {
                        focusedBlockIdRef.current = block.id;
                        setOpenCalloutDropdownId(null);
                        reportFormats({
                          ...activeFormatsRef.current,
                          quote: false,
                          callout: false,
                          calloutType: null,
                          codeblock: false,
                          websnippet: false,
                        });
                      }}
                      onChangeState={(state) => {
                        focusedBlockIdRef.current = block.id;
                        reportFormats(styleStateToActiveFormats(state, block));
                      }}
                      onChangeMarkdown={(md) => {
                        updateBlockText(block.id, fromInputMarkdown(md));
                      }}
                    />
                  );
                }

                if (block.kind === "quote") {
                  return (
                    <View
                      key={`${block.id}-${inputVariant}`}
                      onLayout={() => handleBlockLayout(block.id)}
                      className="flex-row overflow-hidden rounded-l-sm rounded-r-2xl bg-slate-50/70 dark:bg-slate-800/50"
                    >
                      <View className="w-1 shrink-0 bg-slate-300 dark:bg-slate-600" />
                      <View className="min-w-0 flex-1 py-2 pr-2 pl-3">
                        <View className="mb-1 flex-row items-center justify-between">
                          <Text className="font-display-semibold text-[11px] tracking-wide text-slate-500 uppercase dark:text-slate-400">
                            Quote
                          </Text>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Remove quote"
                            hitSlop={8}
                            disabled={!editable}
                            onPress={() => unwrapSpecialBlock(block.id)}
                            className="rounded-md p-1 active:bg-slate-200 dark:active:bg-slate-700"
                          >
                            <XIcon
                              size={15}
                              color={removeIconColor}
                              weight="bold"
                            />
                          </Pressable>
                        </View>
                        {isRawInputMode ? (
                          <TextInput
                            ref={(inst) => {
                              if (inst) rawRefs.current.set(block.id, inst);
                              else rawRefs.current.delete(block.id);
                            }}
                            value={block.markdown}
                            placeholder="Quoted text..."
                            placeholderTextColor={palette.muted}
                            editable={editable}
                            scrollEnabled={false}
                            multiline
                            style={{
                              fontFamily: ED_FONTS.mono,
                              fontSize: 13.5,
                              lineHeight: 20,
                              color: palette.blockquoteText,
                              minHeight: 28,
                            }}
                            textAlignVertical="top"
                            onFocus={() => {
                              focusedBlockIdRef.current = block.id;
                              reportFormats({
                                ...EMPTY_ACTIVE_FORMATS,
                                quote: true,
                              });
                            }}
                            onSelectionChange={(e) => {
                              rawSelectionsRef.current.set(
                                block.id,
                                e.nativeEvent.selection,
                              );
                            }}
                            onChangeText={(md) => {
                              updateBlockText(block.id, md);
                            }}
                          />
                        ) : (
                          <EnrichedMarkdownTextInput
                            key={`${block.id}-preview-${syncVersion}`}
                            ref={getRichRefObject(block.id)}
                            defaultValue={toInputMarkdown(block.markdown)}
                            placeholder="Quoted text..."
                            placeholderTextColor={palette.muted}
                            editable={editable}
                            scrollEnabled={false}
                            multiline
                            markdownShortcuts={MARKDOWN_SHORTCUTS}
                            markdownStyle={editorMarkdownStyle}
                            style={[
                              editorTextStyle,
                              { color: palette.blockquoteText, minHeight: 28 },
                            ]}
                            onFocus={() => {
                              focusedBlockIdRef.current = block.id;
                              reportFormats({
                                ...EMPTY_ACTIVE_FORMATS,
                                quote: true,
                              });
                            }}
                            onChangeState={(state) => {
                              focusedBlockIdRef.current = block.id;
                              reportFormats(
                                styleStateToActiveFormats(state, block),
                              );
                            }}
                            onChangeMarkdown={(md) => {
                              updateBlockText(block.id, fromInputMarkdown(md));
                            }}
                          />
                        )}
                      </View>
                    </View>
                  );
                }

                if (block.kind === "callout") {
                  const visuals = getCalloutVisuals(block.calloutType);
                  const CalloutIcon = visuals.Icon;
                  const isDropdownOpen = openCalloutDropdownId === block.id;
                  return (
                    <View
                      key={`${block.id}-${inputVariant}`}
                      onLayout={() => handleBlockLayout(block.id)}
                      className={`flex-row overflow-hidden rounded-lg ${visuals.containerClass}`}
                    >
                      <View
                        className={`items-center justify-center px-2 py-3 ${visuals.edgeClass}`}
                      >
                        <CalloutIcon size={18} color="#ffffff" weight="bold" />
                      </View>
                      <View className="min-w-0 flex-1 p-2.5">
                        <View className="mb-1.5 flex-row items-center justify-between">
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Callout type ${CALLOUT_LABELS[block.calloutType]}`}
                            accessibilityState={{
                              expanded: isDropdownOpen,
                              disabled: !editable,
                            }}
                            disabled={!editable}
                            onPress={() =>
                              setOpenCalloutDropdownId((prev) =>
                                prev === block.id ? null : block.id,
                              )
                            }
                            className={`rounded-full px-2.5 py-0.5 ${visuals.badgeClass}`}
                          >
                            <Text className="font-display-semibold text-[11px] text-white uppercase">
                              {CALLOUT_LABELS[block.calloutType]}{" "}
                              {isDropdownOpen ? "▴" : "▾"}
                            </Text>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Remove callout"
                            hitSlop={8}
                            disabled={!editable}
                            onPress={() => {
                              setOpenCalloutDropdownId((prev) =>
                                prev === block.id ? null : prev,
                              );
                              unwrapSpecialBlock(block.id);
                            }}
                            className="rounded-md p-1 active:bg-black/10 dark:active:bg-white/10"
                          >
                            <XIcon
                              size={15}
                              color={removeIconColor}
                              weight="bold"
                            />
                          </Pressable>
                        </View>

                        {isDropdownOpen && (
                          <View className="mb-2">
                            <InlineDropdownMenu
                              options={CALLOUT_DROPDOWN_OPTIONS}
                              selectedValue={block.calloutType}
                              disabled={!editable}
                              onSelect={(nextType) => {
                                const nextBlocks = blocksRef.current.map((b) =>
                                  b.id === block.id && b.kind === "callout"
                                    ? { ...b, calloutType: nextType }
                                    : b,
                                );
                                commitBlocks(nextBlocks, true);
                                if (focusedBlockIdRef.current === block.id) {
                                  reportFormats({
                                    ...activeFormatsRef.current,
                                    callout: true,
                                    calloutType: nextType,
                                  });
                                }
                                setOpenCalloutDropdownId(null);
                              }}
                            />
                          </View>
                        )}

                        {isRawInputMode ? (
                          <TextInput
                            ref={(inst) => {
                              if (inst) rawRefs.current.set(block.id, inst);
                              else rawRefs.current.delete(block.id);
                            }}
                            value={block.markdown}
                            placeholder="Callout message..."
                            placeholderTextColor={palette.muted}
                            editable={editable}
                            scrollEnabled={false}
                            multiline
                            style={{
                              fontFamily: ED_FONTS.mono,
                              fontSize: 13.5,
                              lineHeight: 20,
                              color: palette.text,
                              minHeight: 28,
                            }}
                            textAlignVertical="top"
                            onFocus={() => {
                              focusedBlockIdRef.current = block.id;
                              setOpenCalloutDropdownId(null);
                              reportFormats({
                                ...EMPTY_ACTIVE_FORMATS,
                                callout: true,
                                calloutType: block.calloutType,
                              });
                            }}
                            onSelectionChange={(e) => {
                              rawSelectionsRef.current.set(
                                block.id,
                                e.nativeEvent.selection,
                              );
                            }}
                            onChangeText={(md) => {
                              updateBlockText(block.id, md);
                            }}
                          />
                        ) : (
                          <EnrichedMarkdownTextInput
                            key={`${block.id}-preview-${syncVersion}`}
                            ref={getRichRefObject(block.id)}
                            defaultValue={toInputMarkdown(block.markdown)}
                            placeholder="Callout message..."
                            placeholderTextColor={palette.muted}
                            editable={editable}
                            scrollEnabled={false}
                            multiline
                            markdownShortcuts={MARKDOWN_SHORTCUTS}
                            markdownStyle={editorMarkdownStyle}
                            style={[editorTextStyle, { minHeight: 28 }]}
                            onFocus={() => {
                              focusedBlockIdRef.current = block.id;
                              setOpenCalloutDropdownId(null);
                              reportFormats({
                                ...EMPTY_ACTIVE_FORMATS,
                                callout: true,
                                calloutType: block.calloutType,
                              });
                            }}
                            onChangeState={(state) => {
                              focusedBlockIdRef.current = block.id;
                              reportFormats(
                                styleStateToActiveFormats(state, block),
                              );
                            }}
                            onChangeMarkdown={(md) => {
                              updateBlockText(block.id, fromInputMarkdown(md));
                            }}
                          />
                        )}
                      </View>
                    </View>
                  );
                }

                if (block.kind === "codeblock") {
                  return (
                    <View
                      key={`${block.id}-${syncVersion}`}
                      onLayout={() => handleBlockLayout(block.id)}
                    >
                      <CodeEditorBlock
                        inputRef={(inst) => {
                          if (inst) {
                            codeRefs.current.set(block.id, inst);
                          } else {
                            codeRefs.current.delete(block.id);
                          }
                        }}
                        initialCode={block.code}
                        language={block.language}
                        runnable={block.runnable}
                        lineNumbers={block.lineNumbers}
                        courseId={courseId}
                        editable={editable}
                        onPressLanguage={() =>
                          setLangModal({
                            blockId: block.id,
                            currentLang: normalizeCodeLanguage(block.language),
                            query: "",
                          })
                        }
                        onToggleRunnable={(nextRunnable) => {
                          const nextBlocks = blocksRef.current.map((b) =>
                            b.id === block.id && b.kind === "codeblock"
                              ? { ...b, runnable: nextRunnable }
                              : b,
                          );
                          commitBlocks(nextBlocks, true);
                        }}
                        onToggleLineNumbers={(nextLineNumbers) => {
                          const nextBlocks = blocksRef.current.map((b) =>
                            b.id === block.id && b.kind === "codeblock"
                              ? { ...b, lineNumbers: nextLineNumbers }
                              : b,
                          );
                          commitBlocks(nextBlocks, true);
                        }}
                        onRemove={() => removeBlock(block.id)}
                        onFocus={() => {
                          focusedBlockIdRef.current = block.id;
                          setOpenCalloutDropdownId(null);
                          reportFormats({
                            ...EMPTY_ACTIVE_FORMATS,
                            codeblock: true,
                          });
                        }}
                        onChangeCode={(nextCode) => {
                          const nextBlocks = blocksRef.current.map((b) =>
                            b.id === block.id && b.kind === "codeblock"
                              ? { ...b, code: nextCode }
                              : b,
                          );
                          blocksRef.current = nextBlocks;
                          const nextMd =
                            serializeEditorBlocksToMarkdown(nextBlocks);
                          emitMarkdown(nextMd);
                        }}
                      />
                    </View>
                  );
                }

                if (block.kind === "websnippet") {
                  return (
                    <View
                      key={`${block.id}-${syncVersion}`}
                      onLayout={() => handleBlockLayout(block.id)}
                    >
                      <WebSnippetEditorBlock
                        inputRef={(inst) => {
                          if (inst) {
                            codeRefs.current.set(block.id, inst);
                          } else {
                            codeRefs.current.delete(block.id);
                          }
                        }}
                        initialHtml={block.html}
                        initialCss={block.css}
                        initialJs={block.js}
                        editable={editable}
                        onRemove={() => removeBlock(block.id)}
                        onFocus={() => {
                          focusedBlockIdRef.current = block.id;
                          setOpenCalloutDropdownId(null);
                          reportFormats({
                            ...EMPTY_ACTIVE_FORMATS,
                            websnippet: true,
                          });
                        }}
                        onChangeFiles={({ html, css, js }) => {
                          const nextBlocks = blocksRef.current.map((b) =>
                            b.id === block.id && b.kind === "websnippet"
                              ? { ...b, html, css, js }
                              : b,
                          );
                          blocksRef.current = nextBlocks;
                          const nextMd =
                            serializeEditorBlocksToMarkdown(nextBlocks);
                          emitMarkdown(nextMd);
                        }}
                      />
                    </View>
                  );
                }

                if (block.kind === "math") {
                  return (
                    <Pressable
                      key={block.id}
                      disabled={!editable}
                      onPress={() =>
                        setMathModal({
                          targetBlockId: null,
                          editMathBlockId: block.id,
                          latex: block.latex,
                        })
                      }
                      className="flex-row items-center justify-between rounded-xl border border-purple-200 bg-purple-50/60 px-3 py-2.5 dark:border-purple-900 dark:bg-purple-950/30"
                    >
                      <View className="flex-1 pr-2">
                        <LatexPreview
                          latex={block.latex}
                          markdownStyle={readerMarkdownStyle}
                        />
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Remove equation"
                        hitSlop={8}
                        disabled={!editable}
                        onPress={() => removeBlock(block.id)}
                        className="rounded-md p-1 active:bg-purple-200/70 dark:active:bg-purple-900/50"
                      >
                        <XIcon
                          size={15}
                          color={removeIconColor}
                          weight="bold"
                        />
                      </Pressable>
                    </Pressable>
                  );
                }

                if (block.kind === "video") {
                  return (
                    <View
                      key={block.id}
                      className="rounded-xl border border-gray-200 bg-gray-50 p-2.5 dark:border-neutral-800 dark:bg-neutral-950"
                    >
                      <View className="mb-1.5 flex-row items-center justify-between">
                        <Text className="font-display-semibold text-[11px] tracking-wide text-gray-500 uppercase dark:text-neutral-400">
                          Video
                        </Text>
                        <View className="flex-row items-center gap-x-2">
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Edit video"
                            hitSlop={4}
                            disabled={!editable}
                            onPress={() =>
                              setVideoModal({
                                targetBlockId: null,
                                editVideoBlockId: block.id,
                                src: block.src,
                                error: null,
                              })
                            }
                            className="flex-row items-center gap-x-1 rounded-lg bg-[#70069f] px-2.5 py-1 active:bg-purple-900"
                          >
                            <Text className="text-xs font-semibold text-white">
                              Edit
                            </Text>
                            <PencilSimpleIcon
                              size={12}
                              color="white"
                              weight="bold"
                            />
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Remove video"
                            hitSlop={8}
                            disabled={!editable}
                            onPress={() => removeBlock(block.id)}
                            className="rounded-md p-1 active:bg-gray-200 dark:active:bg-neutral-800"
                          >
                            <XIcon
                              size={15}
                              color={removeIconColor}
                              weight="bold"
                            />
                          </Pressable>
                        </View>
                      </View>
                      <VideoComponent
                        node={{
                          type: "element",
                          tag: "video",
                          attrs: {
                            src: block.src,
                            ...(block.width ? { width: block.width } : {}),
                            ...(block.height ? { height: block.height } : {}),
                          },
                          children: [],
                          selfClosing: true,
                        }}
                      />
                    </View>
                  );
                }

                if (block.kind === "image") {
                  const w = Number(block.width);
                  const h = Number(block.height);
                  const ratio =
                    Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0
                      ? w / h
                      : 1;
                  return (
                    <View
                      key={block.id}
                      className="rounded-xl border border-gray-200 bg-gray-50 p-2.5 dark:border-neutral-800 dark:bg-neutral-950"
                    >
                      <View className="mb-1 flex-row items-center justify-between">
                        <Text className="font-display-semibold text-[11px] tracking-wide text-gray-500 uppercase dark:text-neutral-400">
                          Image
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Remove image"
                          hitSlop={8}
                          disabled={!editable}
                          onPress={() => removeBlock(block.id)}
                          className="rounded-md p-1 active:bg-gray-200 dark:active:bg-neutral-800"
                        >
                          <XIcon
                            size={15}
                            color={removeIconColor}
                            weight="bold"
                          />
                        </Pressable>
                      </View>
                      <ContentImage uri={block.src} aspectRatio={ratio} />
                    </View>
                  );
                }

                // Preserved attachment block (file/iframe/table)
                return (
                  <View
                    key={block.id}
                    className="rounded-xl border border-gray-200 bg-gray-50 p-2.5 dark:border-neutral-800 dark:bg-neutral-950"
                  >
                    <View className="mb-1 flex-row items-center justify-between">
                      <Text className="font-display-semibold text-[11px] tracking-wide text-gray-500 uppercase dark:text-neutral-400">
                        Attachment
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Remove attachment"
                        hitSlop={8}
                        disabled={!editable}
                        onPress={() => removeBlock(block.id)}
                        className="rounded-md p-1 active:bg-gray-200 dark:active:bg-neutral-800"
                      >
                        <XIcon
                          size={15}
                          color={removeIconColor}
                          weight="bold"
                        />
                      </Pressable>
                    </View>
                    <PreservedAttachmentPreview rawXml={block.rawXml} />
                  </View>
                );
              })}
            </View>
          </View>
        )}

        {showPreviewPane && (
          <View
            key="preview-pane"
            className={
              isSplitView
                ? "min-w-0 flex-1 bg-gray-50/30 dark:bg-neutral-950/30"
                : undefined
            }
          >
            {isSplitView && (
              <View
                key="preview-pane-header"
                className="border-b border-gray-200 bg-gray-50/80 px-3 py-1.5 dark:border-neutral-800 dark:bg-neutral-950/60"
              >
                <Text className="font-display-semibold text-[11px] tracking-wide text-gray-500 uppercase dark:text-neutral-400">
                  Preview
                </Text>
              </View>
            )}
            <View className="p-3" style={{ minHeight }}>
              {previewAst ? (
                <MarkdownContent
                  node={previewAst}
                  context={courseId !== undefined ? { courseId } : undefined}
                />
              ) : (
                <Text className="font-display text-sm text-gray-400 italic dark:text-neutral-500">
                  Nothing to preview yet.
                </Text>
              )}
            </View>
          </View>
        )}
      </View>

      {/* Link editor dialog */}
      <Dialog
        visible={linkModal !== null}
        onClose={() => setLinkModal(null)}
        title={linkModal?.isEdit ? "Edit Link" : "Insert Link"}
        closeLabel="Close link dialog"
        footer={
          <View className="flex-row items-center justify-between">
            {linkModal?.isEdit ? (
              <DialogButton
                label="Remove"
                variant="destructive-ghost"
                onPress={handleRemoveLink}
                icon={<TrashIcon size={15} color="#ef4444" />}
              />
            ) : (
              <View />
            )}

            <View className="flex-row items-center gap-x-2">
              <DialogButton
                label="Cancel"
                variant="secondary"
                onPress={() => setLinkModal(null)}
              />
              <DialogButton
                label={linkModal?.isEdit ? "Save" : "Insert"}
                variant="primary"
                onPress={handleSaveLink}
              />
            </View>
          </View>
        }
      >
        <View className="gap-y-3">
          {!linkModal?.isEdit && (
            <View className="gap-y-1">
              <Text className="font-display-semibold text-xs uppercase text-neutral-500 dark:text-neutral-400">
                Link Text
              </Text>
              <TextInput
                value={linkModal?.text ?? ""}
                onChangeText={(text) =>
                  setLinkModal((prev) =>
                    prev ? { ...prev, text, error: null } : prev,
                  )
                }
                placeholder="Optional display text"
                placeholderTextColor={palette.muted}
                className="font-display rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
              />
            </View>
          )}

          <View className="gap-y-1">
            <Text className="font-display-semibold text-xs uppercase text-neutral-500 dark:text-neutral-400">
              URL
            </Text>
            <TextInput
              value={linkModal?.href ?? ""}
              onChangeText={(href) =>
                setLinkModal((prev) =>
                  prev ? { ...prev, href, error: null } : prev,
                )
              }
              placeholder="https://example.com"
              placeholderTextColor={palette.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              autoFocus
              className="font-mono rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
            />
          </View>

          {linkModal?.error && (
            <Text className="font-display text-xs text-red-600 dark:text-red-400">
              {linkModal.error}
            </Text>
          )}
        </View>
      </Dialog>

      {/* Video editor dialog */}
      <Dialog
        visible={videoModal !== null}
        onClose={() => setVideoModal(null)}
        title={videoModal?.editVideoBlockId ? "Edit Video" : "Insert Video"}
        closeLabel="Close video dialog"
        footer={
          <View className="flex-row items-center justify-end gap-x-2">
            <DialogButton
              label="Cancel"
              variant="secondary"
              onPress={() => setVideoModal(null)}
            />
            <DialogButton
              label={videoModal?.editVideoBlockId ? "Save" : "Insert"}
              variant="primary"
              onPress={handleSaveVideo}
            />
          </View>
        }
      >
        <View className="gap-y-3">
          <View className="gap-y-1">
            <Text className="font-display-semibold text-xs uppercase text-neutral-500 dark:text-neutral-400">
              Video URL
            </Text>
            <TextInput
              value={videoModal?.src ?? ""}
              onChangeText={(src) =>
                setVideoModal((prev) =>
                  prev ? { ...prev, src, error: null } : prev,
                )
              }
              placeholder="https://www.youtube.com/watch?v=..."
              placeholderTextColor={palette.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              autoFocus
              className="font-mono rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
            />
          </View>

          {videoModal?.error && (
            <Text className="font-display text-xs text-red-600 dark:text-red-400">
              {videoModal.error}
            </Text>
          )}
        </View>
      </Dialog>

      {/* LaTeX equation dialog with live native EnrichedMarkdownText RaTeX preview */}
      <Dialog
        visible={mathModal !== null}
        onClose={() => setMathModal(null)}
        title={
          mathModal?.editMathBlockId
            ? "Edit LaTeX Equation"
            : "Insert LaTeX Equation"
        }
        closeLabel="Close equation dialog"
        footer={
          <View className="flex-row items-center justify-end gap-x-2">
            <DialogButton
              label="Cancel"
              variant="secondary"
              onPress={() => setMathModal(null)}
            />
            <DialogButton
              label={mathModal?.editMathBlockId ? "Update" : "Insert"}
              variant="primary"
              onPress={handleSaveMath}
            />
          </View>
        }
      >
        <View className="gap-y-3">
          {/* Live native RaTeX preview via EnrichedMarkdownText */}
          <View className="min-h-16 items-center justify-center rounded-xl border border-purple-200 bg-purple-50/60 px-3 py-3 dark:border-purple-900 dark:bg-purple-950/30">
            <LatexPreview
              latex={mathModal?.latex ?? ""}
              markdownStyle={readerMarkdownStyle}
              showHint
              fullWidth
            />
          </View>

          {/* Quick symbol chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            contentContainerStyle={{ gap: 6 }}
          >
            {QUICK_MATH_SNIPPETS.map((chip) => (
              <Pressable
                key={chip.label}
                onPress={() =>
                  setMathModal((prev) =>
                    prev
                      ? { ...prev, latex: `${prev.latex}${chip.insert}` }
                      : prev,
                  )
                }
                className="rounded-lg border border-neutral-300 bg-neutral-50 px-2.5 py-1 active:bg-purple-100 dark:border-neutral-700 dark:bg-neutral-800 dark:active:bg-purple-950"
              >
                <Text className="font-mono text-xs text-neutral-800 dark:text-slate-200">
                  {chip.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          <TextInput
            value={mathModal?.latex ?? ""}
            onChangeText={(latex) =>
              setMathModal((prev) => (prev ? { ...prev, latex } : prev))
            }
            placeholder="e.g. x^2 + y^2 = r^2"
            placeholderTextColor={palette.muted}
            autoCapitalize="none"
            autoCorrect={false}
            multiline
            autoFocus
            className="font-mono min-h-16 rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
            textAlignVertical="top"
          />
        </View>
      </Dialog>

      {/* Code block language picker dialog */}
      <Dialog
        visible={langModal !== null}
        onClose={() => setLangModal(null)}
        title="Code Language"
        closeLabel="Close language picker"
        size="sm"
        cardClassName="max-h-[70%]"
      >
        <TextInput
          value={langModal?.query ?? ""}
          onChangeText={(query) =>
            setLangModal((prev) => (prev ? { ...prev, query } : prev))
          }
          placeholder="Search languages..."
          placeholderTextColor={palette.muted}
          autoCapitalize="none"
          autoCorrect={false}
          className="font-display mb-2.5 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
        />

        <ScrollView
          showsVerticalScrollIndicator
          keyboardShouldPersistTaps="handled"
        >
          {filteredLanguages.map((opt) => {
            const selected = (langModal?.currentLang || "txt") === opt.code;
            return (
              <Pressable
                key={opt.code}
                onPress={() => {
                  if (!langModal) return;
                  const nextLang = opt.code === "txt" ? "" : opt.code;
                  const nextBlocks = blocksRef.current.map((b) =>
                    b.id === langModal.blockId && b.kind === "codeblock"
                      ? {
                          ...b,
                          language: nextLang,
                          runnable: isLangRunnable(nextLang)
                            ? b.runnable
                            : false,
                        }
                      : b,
                  );
                  commitBlocks(nextBlocks, true);
                  setLangModal(null);
                }}
                className={`flex-row items-center justify-between rounded-xl px-3 py-2.5 ${
                  selected
                    ? "bg-purple-50 dark:bg-purple-950/60"
                    : "active:bg-neutral-100 dark:active:bg-neutral-800"
                }`}
              >
                <View className="flex-row items-center gap-x-2">
                  <Text
                    className={`font-display-semibold text-sm ${
                      selected
                        ? "text-[#70069e] dark:text-purple-300"
                        : "text-neutral-900 dark:text-slate-100"
                    }`}
                  >
                    {opt.label}
                  </Text>
                  <Text className="font-mono text-xs text-neutral-400 dark:text-neutral-500">
                    {opt.code}
                  </Text>
                </View>
                {selected && (
                  <CheckIcon
                    size={16}
                    color={isDark ? "#c084fc" : "#70069e"}
                    weight="bold"
                  />
                )}
              </Pressable>
            );
          })}
        </ScrollView>
      </Dialog>
    </View>
  );
}
