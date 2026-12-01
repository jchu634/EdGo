import {
  ArrowUUpLeftIcon,
  ArrowUUpRightIcon,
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
  QuotesIcon,
  TextBIcon,
  TextHOneIcon,
  TextItalicIcon,
  TextUnderlineIcon,
  TrashIcon,
  WarningIcon,
  WarningOctagonIcon,
  XIcon,
} from "phosphor-react-native";
import type React from "react";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  EnrichedMarkdownText,
  EnrichedMarkdownTextInput,
  type EnrichedMarkdownTextInputInstance,
  type StyleState,
} from "react-native-enriched-markdown";
import { useUniwind } from "uniwind";
import ContentImage from "@/src/components/ContentImage";
import FileComponent from "@/src/components/FileComponent";
import VideoComponent from "@/src/components/VideoComponent";
import WebSnippetComponent from "@/src/components/WebSnippetComponent";
import { type EdCalloutType, parseEdXmlToAst } from "@/src/lib/edDocument";
import {
  CALLOUT_CYCLE,
  CALLOUT_LABELS,
  CODE_LANGUAGE_OPTIONS,
  createBlockId,
  type EditorBlock,
  fromInputMarkdown,
  getCodeLanguageLabel,
  normalizeCodeLanguage,
  parseMarkdownToEditorBlocks,
  sanitizeUrl,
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
  { label: "×", insert: "\\times " },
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
  callout: false,
  calloutType: null,
  spoiler: false,
};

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

// Minor (inline) formatting actions
const MINOR_TOOLBAR_ACTIONS: ToolbarAction[] = [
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
    id: "code",
    label: "Inline code",
    isActive: (f) => f.code,
    icon: (color) => <CodeIcon size={17} color={color} />,
  },
  {
    id: "link",
    label: "Insert link",
    isActive: (f) => f.link,
    icon: (color) => <LinkIcon size={17} color={color} />,
  },
];

// Major (block-sized) formatting actions
const MAJOR_TOOLBAR_ACTIONS: ToolbarAction[] = [
  {
    id: "heading",
    label: "Heading",
    isActive: (f) => f.heading,
    icon: (color) => <TextHOneIcon size={17} color={color} />,
  },
  {
    id: "codeblock",
    label: "Code block",
    isActive: (f) => f.codeblock,
    icon: (color) => <CodeBlockIcon size={17} color={color} />,
  },
  {
    id: "math",
    label: "LaTeX equation",
    icon: (color) => <FunctionIcon size={17} color={color} />,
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
  {
    id: "spoiler",
    label: "Spoiler",
    isActive: (f) => f.spoiler,
    icon: (color) => <EyeSlashIcon size={17} color={color} />,
  },
];

export interface RichContentToolbarProps {
  activeFormats?: ActiveFormats;
  onToolbarAction: (actionId: string) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  editable?: boolean;
}

export function RichContentToolbar({
  activeFormats = EMPTY_ACTIVE_FORMATS,
  onToolbarAction,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  editable = true,
}: RichContentToolbarProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const iconColor = isDark ? "#e2e8f0" : "#374151";

  const undoEnabled = editable && canUndo;
  const redoEnabled = editable && canRedo;

  return (
    <View className="border-y border-gray-200 bg-white/95 dark:border-neutral-800 dark:bg-neutral-950">
      {/* Row 1: Inline formatting on left, Undo/Redo pinned on right */}
      <View className="flex-row items-center">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          className="flex-1"
          contentContainerStyle={{
            paddingHorizontal: 12,
            paddingTop: 6,
            paddingBottom: 4,
            gap: 6,
          }}
        >
          {MINOR_TOOLBAR_ACTIONS.map((action) => {
            const active = Boolean(action.isActive?.(activeFormats));
            return (
              <Pressable
                key={action.id}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                accessibilityState={{ selected: active, disabled: !editable }}
                disabled={!editable}
                onPress={() => onToolbarAction(action.id)}
                className={`size-9 items-center justify-center rounded-lg border ${
                  active
                    ? "border-[#70069e] bg-[#70069e]"
                    : "border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950"
                } ${editable ? "" : "opacity-50"}`}
              >
                {action.icon(active ? "#ffffff" : iconColor)}
              </Pressable>
            );
          })}
        </ScrollView>

        {(onUndo || onRedo) && (
          <View className="flex-row items-center gap-x-1.5 border-l border-gray-200 py-1 pr-3 pl-2 dark:border-neutral-800">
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

      {/* Row 2: Major block formatting */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        className="border-t border-gray-100 dark:border-neutral-900"
        contentContainerStyle={{
          paddingHorizontal: 12,
          paddingTop: 4,
          paddingBottom: 6,
          gap: 6,
        }}
      >
        {MAJOR_TOOLBAR_ACTIONS.map((action) => {
          const active = Boolean(action.isActive?.(activeFormats));
          return (
            <Pressable
              key={action.id}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              accessibilityState={{ selected: active, disabled: !editable }}
              disabled={!editable}
              onPress={() => onToolbarAction(action.id)}
              className={`size-9 items-center justify-center rounded-lg border ${
                active
                  ? "border-[#70069e] bg-[#70069e]"
                  : "border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950"
              } ${editable ? "" : "opacity-50"}`}
            >
              {action.icon(active ? "#ffffff" : iconColor)}
            </Pressable>
          );
        })}
      </ScrollView>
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

interface MathModalState {
  targetBlockId: string | null;
  editMathBlockId: string | null;
  latex: string;
  isBlock: boolean;
}

interface LangModalState {
  blockId: string;
  currentLang: string;
  query: string;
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
    return <WebSnippetComponent />;
  }

  return (
    <Text className="font-display text-xs text-gray-600 dark:text-neutral-300">
      Preserved {mediaNode.tag} attachment
    </Text>
  );
}

function mergeAdjacentRichBlocks(blocks: EditorBlock[]): EditorBlock[] {
  const merged: EditorBlock[] = [];
  for (const block of blocks) {
    const prev = merged[merged.length - 1];
    if (block.kind === "rich" && prev?.kind === "rich") {
      const combined = [prev.markdown, block.markdown]
        .filter((s) => s.length > 0)
        .join("\n\n");
      merged[merged.length - 1] = { ...prev, markdown: combined };
    } else {
      merged.push(block);
    }
  }
  if (merged.length === 0) {
    return [{ id: createBlockId("rich"), kind: "rich", markdown: "" }];
  }
  return merged;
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
    callout: block?.kind === "callout",
    calloutType: block?.kind === "callout" ? block.calloutType : null,
    spoiler: state.spoiler.isActive,
  };
}

export interface RichContentEditorProps {
  ref?: React.Ref<RichContentEditorHandle>;
  value: string;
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
}

export default function RichContentEditor({
  ref,
  value,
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
}: RichContentEditorProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const palette = getMarkdownPalette(isDark);
  const editorMarkdownStyle = getEditorMarkdownStyle(isDark);
  const editorTextStyle = getEditorTextStyle(isDark);
  const readerMarkdownStyle = getReaderMarkdownStyle(isDark);

  const [blocks, setBlocks] = useState<EditorBlock[]>(() =>
    parseMarkdownToEditorBlocks(value),
  );
  // Incremented ONLY on external value changes (Undo/Redo/Draft restore/Template)
  const [syncVersion, setSyncVersion] = useState(0);
  const [activeFormats, setActiveFormats] =
    useState<ActiveFormats>(EMPTY_ACTIVE_FORMATS);

  const [linkModal, setLinkModal] = useState<LinkModalState | null>(null);
  const [mathModal, setMathModal] = useState<MathModalState | null>(null);
  const [langModal, setLangModal] = useState<LangModalState | null>(null);

  const lastSyncedMarkdownRef = useRef(value);
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;

  const focusedBlockIdRef = useRef<string | null>(blocks[0]?.id ?? null);
  const activeFormatsRef = useRef<ActiveFormats>(EMPTY_ACTIVE_FORMATS);
  const richRefs = useRef(
    new Map<
      string,
      React.RefObject<EnrichedMarkdownTextInputInstance | null>
    >(),
  );
  const codeRefs = useRef(
    new Map<string, React.ComponentRef<typeof TextInput> | null>(),
  );
  const pendingFocusBlockIdRef = useRef<string | null>(null);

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
      activeFormatsRef.current = next;
      setActiveFormats(next);
      onActiveFormatsChange?.(next);
    },
    [onActiveFormatsChange],
  );

  // Sync external value changes (Undo/Redo, category template, draft restore)
  useEffect(() => {
    if (value === lastSyncedMarkdownRef.current) return;
    lastSyncedMarkdownRef.current = value;
    const nextBlocks = parseMarkdownToEditorBlocks(value);
    setBlocks(nextBlocks);
    focusedBlockIdRef.current = nextBlocks[0]?.id ?? null;
    setSyncVersion((v) => v + 1);
  }, [value]);

  // Focus newly inserted block after commit
  useEffect(() => {
    const targetId = pendingFocusBlockIdRef.current;
    if (!targetId) return;
    pendingFocusBlockIdRef.current = null;
    const richInst = getRichInstance(targetId);
    if (richInst) {
      richInst.focus();
      return;
    }
    const codeInst = codeRefs.current.get(targetId);
    if (codeInst) {
      codeInst.focus();
    }
  });

  const commitBlocks = useCallback(
    (nextBlocks: EditorBlock[], forceCheckpoint = false) => {
      const normalized = mergeAdjacentRichBlocks(nextBlocks);
      blocksRef.current = normalized;
      setBlocks(normalized);
      const nextMd = serializeEditorBlocksToMarkdown(normalized);
      lastSyncedMarkdownRef.current = nextMd;
      onChangeValue(nextMd, { forceCheckpoint });
    },
    [onChangeValue],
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
      // Avoid unnecessary React state update if only text inside an uncontrolled native input changed,
      // while still syncing the serialized Markdown up to the composer!
      const nextMd = serializeEditorBlocksToMarkdown(nextBlocks);
      if (nextMd !== lastSyncedMarkdownRef.current) {
        lastSyncedMarkdownRef.current = nextMd;
        onChangeValue(nextMd, { forceCheckpoint });
      }
    },
    [onChangeValue],
  );

  const getActiveBlock = useCallback((): EditorBlock => {
    const currentBlocks = blocksRef.current;
    const found = currentBlocks.find((b) => b.id === focusedBlockIdRef.current);
    return found ?? currentBlocks[0];
  }, []);

  const unwrapSpecialBlock = useCallback(
    (blockId: string) => {
      const current = blocksRef.current;
      const target = current.find((b) => b.id === blockId);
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
      focusedBlockIdRef.current = replacement.id;
      pendingFocusBlockIdRef.current = replacement.id;
      commitBlocks(nextBlocks, true);
      setSyncVersion((v) => v + 1);
      reportFormats({
        ...EMPTY_ACTIVE_FORMATS,
      });
    },
    [commitBlocks, reportFormats],
  );

  const removeBlock = useCallback(
    (blockId: string) => {
      const nextBlocks = blocksRef.current.filter((b) => b.id !== blockId);
      const merged = mergeAdjacentRichBlocks(nextBlocks);
      focusedBlockIdRef.current = merged[0]?.id ?? null;
      commitBlocks(merged, true);
      setSyncVersion((v) => v + 1);
      reportFormats(EMPTY_ACTIVE_FORMATS);
    },
    [commitBlocks, reportFormats],
  );

  const insertOrToggleBlock = useCallback(
    (kind: "quote" | "callout" | "codeblock") => {
      const current = blocksRef.current;
      const active = getActiveBlock();
      if (active.kind === kind) {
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
            : {
                id: createBlockId("code"),
                kind: "codeblock",
                language: "py",
                code: "",
              };

      const idx = current.findIndex((b) => b.id === active.id);
      let nextBlocks: EditorBlock[];
      if (active.kind === "rich" && active.markdown.trim().length === 0) {
        nextBlocks = current.map((b, i) => (i === idx ? newBlock : b));
      } else {
        nextBlocks = [
          ...current.slice(0, idx + 1),
          newBlock,
          ...current.slice(idx + 1),
        ];
      }

      nextBlocks = ensureTrailingRichBlock(nextBlocks);
      focusedBlockIdRef.current = newBlock.id;
      pendingFocusBlockIdRef.current = newBlock.id;
      commitBlocks(nextBlocks, true);
      reportFormats({
        ...EMPTY_ACTIVE_FORMATS,
        quote: kind === "quote",
        callout: kind === "callout",
        calloutType: kind === "callout" ? "info" : null,
        codeblock: kind === "codeblock",
      });
    },
    [commitBlocks, getActiveBlock, reportFormats, unwrapSpecialBlock],
  );

  const applyToolbarAction = useCallback(
    (actionId: string) => {
      if (!editable) return;
      const active = getActiveBlock();
      const richInst = getRichInstance(active.id);

      switch (actionId) {
        case "bold":
          richInst?.toggleBold();
          break;
        case "italic":
          richInst?.toggleItalic();
          break;
        case "underline":
          richInst?.toggleUnderline();
          break;
        case "spoiler":
          richInst?.toggleSpoiler();
          break;
        case "heading":
          richInst?.toggleHeading(2);
          break;
        case "bullet":
          richInst?.toggleUnorderedList();
          break;
        case "numbered":
          richInst?.toggleOrderedList();
          break;
        case "code":
          richInst?.insertText("`code`");
          break;
        case "link": {
          if (!richInst) return;
          const isEditingLink = activeFormatsRef.current.link;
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
        case "math": {
          const isEmptyRich =
            active.kind === "rich" && active.markdown.trim().length === 0;
          setMathModal({
            targetBlockId: active.id,
            editMathBlockId: null,
            latex: "",
            isBlock: isEmptyRich || active.kind !== "rich",
          });
          break;
        }
      }
    },
    [editable, getActiveBlock, getRichInstance, insertOrToggleBlock],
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
    }
    setLinkModal(null);
  };

  const handleRemoveLink = () => {
    if (!linkModal) return;
    getRichInstance(linkModal.targetBlockId)?.removeLink();
    setLinkModal(null);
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
      if (mathModal.isBlock) {
        const nextBlocks = blocksRef.current.map((b) =>
          b.id === mathModal.editMathBlockId && b.kind === "math"
            ? { ...b, latex: trimmed }
            : b,
        );
        commitBlocks(nextBlocks, true);
      } else {
        const nextBlocks = blocksRef.current.map((b) =>
          b.id === mathModal.editMathBlockId
            ? ({
                id: createBlockId("rich"),
                kind: "rich",
                markdown: `$${trimmed}$`,
              } satisfies EditorBlock)
            : b,
        );
        commitBlocks(nextBlocks, true);
        setSyncVersion((v) => v + 1);
      }
      setMathModal(null);
      return;
    }

    if (!mathModal.isBlock && mathModal.targetBlockId) {
      const richInst = getRichInstance(mathModal.targetBlockId);
      if (richInst) {
        richInst.insertText(`$${trimmed}$`);
        setMathModal(null);
        return;
      }
    }

    // Insert new display math block
    const current = blocksRef.current;
    const idx = Math.max(
      0,
      current.findIndex((b) => b.id === mathModal.targetBlockId),
    );
    const active = current[idx];
    const mathBlock: EditorBlock = {
      id: createBlockId("math"),
      kind: "math",
      latex: trimmed,
    };

    let nextBlocks: EditorBlock[];
    if (active?.kind === "rich" && active.markdown.trim().length === 0) {
      nextBlocks = current.map((b, i) => (i === idx ? mathBlock : b));
    } else {
      nextBlocks = [
        ...current.slice(0, idx + 1),
        mathBlock,
        ...current.slice(idx + 1),
      ];
    }
    nextBlocks = ensureTrailingRichBlock(nextBlocks);
    commitBlocks(nextBlocks, true);
    setMathModal(null);
  };

  const handleDeleteMath = () => {
    if (mathModal?.editMathBlockId) {
      removeBlock(mathModal.editMathBlockId);
    }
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

  const cleanLatexPreview = useMemo(() => {
    if (!mathModal) return "";
    return formatLatexForMarkdown(mathModal.latex);
  }, [mathModal]);

  const iconColor = isDark ? "#f1f5f9" : "#111827";

  return (
    <View className="overflow-hidden rounded-xl border border-gray-300 bg-white dark:border-neutral-700 dark:bg-neutral-900">
      {!hideToolbar && (
        <RichContentToolbar
          activeFormats={activeFormats}
          onToolbarAction={applyToolbarAction}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={onUndo}
          onRedo={onRedo}
          editable={editable}
        />
      )}

      {/* Native WYSIWYG block stack */}
      <View className="gap-y-2 p-3" style={{ minHeight }}>
        {blocks.map((block, index) => {
          const isOnlyBlock = blocks.length === 1;

          if (block.kind === "rich") {
            return (
              <EnrichedMarkdownTextInput
                key={`${block.id}-${syncVersion}`}
                ref={getRichRefObject(block.id)}
                defaultValue={toInputMarkdown(block.markdown)}
                placeholder={index === 0 ? placeholder : "Continue writing..."}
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
                    minHeight: isOnlyBlock ? Math.max(120, minHeight - 24) : 32,
                    paddingVertical: 2,
                  },
                ]}
                onFocus={() => {
                  focusedBlockIdRef.current = block.id;
                  reportFormats({
                    ...activeFormatsRef.current,
                    quote: false,
                    callout: false,
                    calloutType: null,
                    codeblock: false,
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
                key={`${block.id}-${syncVersion}`}
                className="flex-row overflow-hidden rounded-l-sm rounded-r-2xl bg-slate-50/70 dark:bg-slate-800/50"
              >
                <View className="w-1 shrink-0 bg-slate-300 dark:bg-slate-600" />
                <View className="flex-1 py-2 pr-2 pl-3">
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
                      className="rounded p-0.5 active:bg-slate-200 dark:active:bg-slate-700"
                    >
                      <XIcon size={14} color={palette.muted} />
                    </Pressable>
                  </View>
                  <EnrichedMarkdownTextInput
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
                      reportFormats(styleStateToActiveFormats(state, block));
                    }}
                    onChangeMarkdown={(md) => {
                      updateBlockText(block.id, fromInputMarkdown(md));
                    }}
                  />
                </View>
              </View>
            );
          }

          if (block.kind === "callout") {
            const visuals = getCalloutVisuals(block.calloutType);
            const CalloutIcon = visuals.Icon;
            return (
              <View
                key={`${block.id}-${syncVersion}`}
                className={`flex-row overflow-hidden rounded-lg ${visuals.containerClass}`}
              >
                <View
                  className={`items-center justify-center px-2 py-3 ${visuals.edgeClass}`}
                >
                  <CalloutIcon size={18} color="#ffffff" weight="bold" />
                </View>
                <View className="flex-1 p-2.5">
                  <View className="mb-1.5 flex-row items-center justify-between">
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Callout type ${CALLOUT_LABELS[block.calloutType]}, tap to switch`}
                      disabled={!editable}
                      onPress={() => {
                        const idx = CALLOUT_CYCLE.indexOf(block.calloutType);
                        const nextType =
                          CALLOUT_CYCLE[(idx + 1) % CALLOUT_CYCLE.length];
                        const nextBlocks = blocksRef.current.map((b) =>
                          b.id === block.id && b.kind === "callout"
                            ? { ...b, calloutType: nextType }
                            : b,
                        );
                        commitBlocks(nextBlocks, true);
                      }}
                      className={`rounded-full px-2 py-0.5 ${visuals.badgeClass}`}
                    >
                      <Text className="font-display-semibold text-[11px] text-white uppercase">
                        {CALLOUT_LABELS[block.calloutType]} ▾
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Remove callout"
                      hitSlop={8}
                      disabled={!editable}
                      onPress={() => unwrapSpecialBlock(block.id)}
                      className="rounded p-0.5"
                    >
                      <XIcon size={14} color={palette.muted} />
                    </Pressable>
                  </View>
                  <EnrichedMarkdownTextInput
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
                      reportFormats({
                        ...EMPTY_ACTIVE_FORMATS,
                        callout: true,
                        calloutType: block.calloutType,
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
                </View>
              </View>
            );
          }

          if (block.kind === "codeblock") {
            return (
              <View
                key={`${block.id}-${syncVersion}`}
                className="overflow-hidden rounded-lg border border-gray-200 bg-gray-50 dark:border-neutral-700 dark:bg-gray-900"
              >
                <View className="flex-row items-center justify-between border-b border-gray-200 bg-gray-100 px-3 py-1.5 dark:border-neutral-800 dark:bg-gray-950">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Choose code language"
                    disabled={!editable}
                    onPress={() =>
                      setLangModal({
                        blockId: block.id,
                        currentLang: normalizeCodeLanguage(block.language),
                        query: "",
                      })
                    }
                    className="rounded-md border border-gray-300 bg-white px-2 py-0.5 dark:border-neutral-700 dark:bg-neutral-900"
                  >
                    <Text className="font-mono-bold text-xs text-gray-800 dark:text-gray-100">
                      {getCodeLanguageLabel(block.language)} ▾
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove code block"
                    hitSlop={8}
                    disabled={!editable}
                    onPress={() => removeBlock(block.id)}
                    className="rounded p-0.5"
                  >
                    <XIcon size={15} color={palette.muted} />
                  </Pressable>
                </View>
                <TextInput
                  ref={(inst) => {
                    if (inst) {
                      codeRefs.current.set(block.id, inst);
                    } else {
                      codeRefs.current.delete(block.id);
                    }
                  }}
                  multiline
                  scrollEnabled={false}
                  editable={editable}
                  autoCapitalize="none"
                  autoCorrect={false}
                  defaultValue={block.code}
                  placeholder="# Write code here..."
                  placeholderTextColor={palette.muted}
                  onFocus={() => {
                    focusedBlockIdRef.current = block.id;
                    reportFormats({
                      ...EMPTY_ACTIVE_FORMATS,
                      codeblock: true,
                    });
                  }}
                  onChangeText={(nextCode) => {
                    const nextBlocks = blocksRef.current.map((b) =>
                      b.id === block.id && b.kind === "codeblock"
                        ? { ...b, code: nextCode }
                        : b,
                    );
                    blocksRef.current = nextBlocks;
                    const nextMd = serializeEditorBlocksToMarkdown(nextBlocks);
                    if (nextMd !== lastSyncedMarkdownRef.current) {
                      lastSyncedMarkdownRef.current = nextMd;
                      onChangeValue(nextMd);
                    }
                  }}
                  style={{
                    fontFamily: ED_FONTS.mono,
                    fontSize: 13.5,
                    lineHeight: 20,
                    color: palette.codeBlockText,
                    padding: 10,
                    minHeight: 54,
                  }}
                  textAlignVertical="top"
                />
              </View>
            );
          }

          if (block.kind === "math") {
            const safeLatex = formatLatexForMarkdown(block.latex);
            return (
              <Pressable
                key={`${block.id}-${syncVersion}`}
                disabled={!editable}
                onPress={() =>
                  setMathModal({
                    targetBlockId: null,
                    editMathBlockId: block.id,
                    latex: block.latex,
                    isBlock: true,
                  })
                }
                className="flex-row items-center justify-between rounded-xl border border-purple-200 bg-purple-50/60 px-3 py-2.5 dark:border-purple-900 dark:bg-purple-950/30"
              >
                <View className="flex-1 pr-2">
                  <EnrichedMarkdownText
                    markdown={`$$${safeLatex}$$`}
                    flavor="github"
                    markdownStyle={readerMarkdownStyle}
                    md4cFlags={READER_MD4C_FLAGS}
                    selectable={false}
                  />
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Remove equation"
                  hitSlop={8}
                  disabled={!editable}
                  onPress={() => removeBlock(block.id)}
                  className="rounded p-1"
                >
                  <XIcon size={15} color={palette.muted} />
                </Pressable>
              </Pressable>
            );
          }

          // Preserved attachment block (image/file/video/web-snippet/table)
          return (
            <View
              key={`${block.id}-${syncVersion}`}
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
                  className="rounded p-0.5"
                >
                  <XIcon size={15} color={palette.muted} />
                </Pressable>
              </View>
              <PreservedAttachmentPreview rawXml={block.rawXml} />
            </View>
          );
        })}
      </View>

      {/* Link editor modal */}
      <Modal
        visible={linkModal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setLinkModal(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="flex-1 items-center justify-center bg-black/50 px-5"
        >
          <View className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
            <View className="mb-3 flex-row items-center justify-between">
              <Text className="font-display-bold text-base text-gray-900 dark:text-slate-100">
                {linkModal?.isEdit ? "Edit Link" : "Insert Link"}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close link dialog"
                onPress={() => setLinkModal(null)}
                className="rounded-lg p-1 active:bg-gray-100 dark:active:bg-neutral-800"
              >
                <XIcon size={18} color={iconColor} />
              </Pressable>
            </View>

            <View className="gap-y-3">
              {!linkModal?.isEdit && (
                <View className="gap-y-1">
                  <Text className="font-display-semibold text-xs text-gray-500 uppercase dark:text-neutral-400">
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
                    className="font-display rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
                  />
                </View>
              )}

              <View className="gap-y-1">
                <Text className="font-display-semibold text-xs text-gray-500 uppercase dark:text-neutral-400">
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
                  className="font-mono rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
                />
              </View>

              {linkModal?.error && (
                <Text className="font-display text-xs text-red-600 dark:text-red-400">
                  {linkModal.error}
                </Text>
              )}

              <View className="mt-1 flex-row items-center justify-between">
                {linkModal?.isEdit ? (
                  <Pressable
                    onPress={handleRemoveLink}
                    className="flex-row items-center gap-x-1 rounded-lg px-2.5 py-2 active:bg-red-50 dark:active:bg-red-950"
                  >
                    <TrashIcon size={15} color="#ef4444" />
                    <Text className="font-display-semibold text-xs text-red-600 dark:text-red-400">
                      Remove
                    </Text>
                  </Pressable>
                ) : (
                  <View />
                )}

                <View className="flex-row items-center gap-x-2">
                  <Pressable
                    onPress={() => setLinkModal(null)}
                    className="rounded-xl border border-gray-300 px-3.5 py-2 active:bg-gray-100 dark:border-neutral-700 dark:active:bg-neutral-800"
                  >
                    <Text className="font-display-semibold text-xs text-gray-700 dark:text-slate-300">
                      Cancel
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={handleSaveLink}
                    className="rounded-xl bg-[#70069e] px-4 py-2 active:bg-purple-900"
                  >
                    <Text className="font-display-semibold text-xs text-white">
                      {linkModal?.isEdit ? "Save" : "Insert"}
                    </Text>
                  </Pressable>
                </View>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* LaTeX equation modal with live native EnrichedMarkdownText RaTeX preview */}
      <Modal
        visible={mathModal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setMathModal(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="flex-1 items-center justify-center bg-black/50 px-5"
        >
          <View className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
            <View className="mb-3 flex-row items-center justify-between">
              <Text className="font-display-bold text-base text-gray-900 dark:text-slate-100">
                {mathModal?.editMathBlockId
                  ? "Edit LaTeX Equation"
                  : "Insert LaTeX Equation"}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close equation dialog"
                onPress={() => setMathModal(null)}
                className="rounded-lg p-1 active:bg-gray-100 dark:active:bg-neutral-800"
              >
                <XIcon size={18} color={iconColor} />
              </Pressable>
            </View>

            <View className="gap-y-3">
              {/* Live native RaTeX preview via EnrichedMarkdownText */}
              <View className="min-h-16 items-center justify-center rounded-xl border border-purple-200 bg-purple-50/60 px-3 py-3 dark:border-purple-900 dark:bg-purple-950/30">
                {cleanLatexPreview ? (
                  <EnrichedMarkdownText
                    markdown={`$$${cleanLatexPreview}$$`}
                    flavor="github"
                    markdownStyle={readerMarkdownStyle}
                    md4cFlags={READER_MD4C_FLAGS}
                    containerStyle={{ width: "100%" }}
                    selectable={false}
                  />
                ) : (
                  <Text className="font-display text-xs text-gray-400 italic dark:text-neutral-500">
                    Live equation preview will appear here
                  </Text>
                )}
              </View>

              {/* Inline vs Display block toggle */}
              <View className="flex-row items-center gap-x-2">
                <Pressable
                  onPress={() =>
                    setMathModal((prev) =>
                      prev ? { ...prev, isBlock: false } : prev,
                    )
                  }
                  className={`flex-1 items-center rounded-lg border py-1.5 ${
                    !mathModal?.isBlock
                      ? "border-[#70069e] bg-[#70069e]"
                      : "border-gray-300 bg-white dark:border-neutral-700 dark:bg-neutral-950"
                  }`}
                >
                  <Text
                    className={`font-display-semibold text-xs ${
                      !mathModal?.isBlock
                        ? "text-white"
                        : "text-gray-700 dark:text-slate-300"
                    }`}
                  >
                    Inline
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() =>
                    setMathModal((prev) =>
                      prev ? { ...prev, isBlock: true } : prev,
                    )
                  }
                  className={`flex-1 items-center rounded-lg border py-1.5 ${
                    mathModal?.isBlock
                      ? "border-[#70069e] bg-[#70069e]"
                      : "border-gray-300 bg-white dark:border-neutral-700 dark:bg-neutral-950"
                  }`}
                >
                  <Text
                    className={`font-display-semibold text-xs ${
                      mathModal?.isBlock
                        ? "text-white"
                        : "text-gray-700 dark:text-slate-300"
                    }`}
                  >
                    Display Block
                  </Text>
                </Pressable>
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
                    className="rounded-lg border border-gray-300 bg-gray-50 px-2.5 py-1 active:bg-purple-100 dark:border-neutral-700 dark:bg-neutral-800 dark:active:bg-purple-950"
                  >
                    <Text className="font-mono text-xs text-gray-800 dark:text-slate-200">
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
                className="font-mono min-h-16 rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
                textAlignVertical="top"
              />

              <View className="mt-1 flex-row items-center justify-between">
                {mathModal?.editMathBlockId ? (
                  <Pressable
                    onPress={handleDeleteMath}
                    className="flex-row items-center gap-x-1 rounded-lg px-2.5 py-2 active:bg-red-50 dark:active:bg-red-950"
                  >
                    <TrashIcon size={15} color="#ef4444" />
                    <Text className="font-display-semibold text-xs text-red-600 dark:text-red-400">
                      Delete
                    </Text>
                  </Pressable>
                ) : (
                  <View />
                )}

                <View className="flex-row items-center gap-x-2">
                  <Pressable
                    onPress={() => setMathModal(null)}
                    className="rounded-xl border border-gray-300 px-3.5 py-2 active:bg-gray-100 dark:border-neutral-700 dark:active:bg-neutral-800"
                  >
                    <Text className="font-display-semibold text-xs text-gray-700 dark:text-slate-300">
                      Cancel
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={handleSaveMath}
                    className="rounded-xl bg-[#70069e] px-4 py-2 active:bg-purple-900"
                  >
                    <Text className="font-display-semibold text-xs text-white">
                      {mathModal?.editMathBlockId ? "Update" : "Insert"}
                    </Text>
                  </Pressable>
                </View>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Code block language picker modal */}
      <Modal
        visible={langModal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setLangModal(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="flex-1 items-center justify-center bg-black/50 px-5"
        >
          <View className="max-h-[70%] w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
            <View className="mb-3 flex-row items-center justify-between">
              <Text className="font-display-bold text-base text-gray-900 dark:text-slate-100">
                Code Language
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close language picker"
                onPress={() => setLangModal(null)}
                className="rounded-lg p-1 active:bg-gray-100 dark:active:bg-neutral-800"
              >
                <XIcon size={18} color={iconColor} />
              </Pressable>
            </View>

            <TextInput
              value={langModal?.query ?? ""}
              onChangeText={(query) =>
                setLangModal((prev) => (prev ? { ...prev, query } : prev))
              }
              placeholder="Search languages..."
              placeholderTextColor={palette.muted}
              autoCapitalize="none"
              autoCorrect={false}
              className="font-display mb-2.5 rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
            />

            <ScrollView
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
            >
              {filteredLanguages.map((opt) => {
                const selected = langModal?.currentLang === opt.code;
                return (
                  <Pressable
                    key={opt.code}
                    onPress={() => {
                      if (!langModal) return;
                      const nextLang = opt.code === "txt" ? "" : opt.code;
                      const nextBlocks = blocksRef.current.map((b) =>
                        b.id === langModal.blockId && b.kind === "codeblock"
                          ? { ...b, language: nextLang }
                          : b,
                      );
                      commitBlocks(nextBlocks, true);
                      setLangModal(null);
                    }}
                    className={`flex-row items-center justify-between rounded-xl px-3 py-2.5 ${
                      selected
                        ? "bg-purple-50 dark:bg-purple-950/60"
                        : "active:bg-gray-100 dark:active:bg-neutral-800"
                    }`}
                  >
                    <View className="flex-row items-center gap-x-2">
                      <Text
                        className={`font-display-semibold text-sm ${
                          selected
                            ? "text-[#70069e] dark:text-purple-300"
                            : "text-gray-900 dark:text-slate-100"
                        }`}
                      >
                        {opt.label}
                      </Text>
                      <Text className="font-mono text-xs text-gray-400 dark:text-neutral-500">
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
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
