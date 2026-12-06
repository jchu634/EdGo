import type React from "react";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
} from "react";
import { Keyboard, Text, useWindowDimensions, View } from "react-native";
import { useUniwind } from "uniwind";
import { renderEditorBlock } from "@/src/components/editor/blocks/BlockRegistry";
import type { BlockRendererContext } from "@/src/components/editor/blocks/types";
import { EditorActiveDialog } from "@/src/components/editor/dialogs/EditorActiveDialog";
import {
  RichContentToolbar,
  SPLIT_VIEW_MIN_WIDTH,
} from "@/src/components/editor/RichContentToolbar";
import {
  type ActiveFormats,
  type EditorToolbarBridge,
  type EditorViewMode,
  EMPTY_ACTIVE_FORMATS,
  type RichContentEditorHandle,
} from "@/src/components/editor/types";
import { useEditorFocusSelection } from "@/src/components/editor/useEditorFocusSelection";
import MarkdownContent from "@/src/components/MarkdownContent";
import {
  editorBlocksToXmlAst,
  serializeEditorBlocksToMarkdown,
} from "@/src/lib/document/editorBlocks";
import {
  createInitialEditorState,
  editorReducer,
  getActiveBlockFromState,
  type RawFormatOp,
} from "@/src/lib/editorReducer";
import {
  getMarkdownPalette,
  getReaderMarkdownStyle,
} from "@/src/lib/markdownTheme";

export type {
  ActiveFormats,
  EditorToolbarBridge,
  EditorViewMode,
  RichContentEditorHandle,
};
export { EMPTY_ACTIVE_FORMATS, RichContentToolbar };

const TOOLBAR_FORMAT_OPS: Record<string, RawFormatOp> = {
  bold: { kind: "wrap", before: "**", after: "**", placeholder: "bold" },
  italic: { kind: "wrap", before: "*", after: "*", placeholder: "italic" },
  underline: {
    kind: "wrap",
    before: "_",
    after: "_",
    placeholder: "underlined",
  },
  spoiler: { kind: "wrap", before: "||", after: "||", placeholder: "spoiler" },
  code: { kind: "wrap", before: "`", after: "`", placeholder: "code" },
  heading1: { kind: "prefix", prefix: "# ", placeholder: "Heading" },
  heading2: { kind: "prefix", prefix: "## ", placeholder: "Heading" },
  bullet: { kind: "prefix", prefix: "- ", placeholder: "Item" },
  numbered: { kind: "prefix", prefix: "1. ", placeholder: "Item" },
};

export interface RichContentEditorProps {
  ref?: React.Ref<RichContentEditorHandle>;
  initialValue: string;
  /** Changes only when a new editing session begins (modal open / draft switch). */
  sessionKey?: string | number;
  courseId?: number;
  initialViewMode?: EditorViewMode;
  allowSplitView?: boolean;
  toolbarBridge?: EditorToolbarBridge;
  onDraftChange?: (markdown: string) => void;
  hideToolbar?: boolean;
  placeholder?: string;
  minHeight?: number;
  autoFocus?: boolean;
  editable?: boolean;
}

export default function RichContentEditor({
  ref,
  initialValue,
  sessionKey = 0,
  courseId,
  initialViewMode,
  allowSplitView,
  toolbarBridge,
  onDraftChange,
  hideToolbar = false,
  placeholder = "Write your message...",
  minHeight = 160,
  autoFocus = false,
  editable = true,
}: RichContentEditorProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const palette = getMarkdownPalette(isDark);
  const readerMarkdownStyle = getReaderMarkdownStyle(isDark);
  const { width: windowWidth } = useWindowDimensions();

  const canSplitView = allowSplitView ?? windowWidth >= SPLIT_VIEW_MIN_WIDTH;
  const resolvedDefaultMode: EditorViewMode =
    initialViewMode ?? (canSplitView ? "both" : "raw");

  const [state, dispatch] = useReducer(editorReducer, undefined, () =>
    createInitialEditorState(initialValue, resolvedDefaultMode),
  );

  const activeViewMode: EditorViewMode =
    state.viewMode === "both" && !canSplitView ? "raw" : state.viewMode;
  const isReadOnlyPreview = activeViewMode === "preview";
  const isSplitView = canSplitView && activeViewMode === "both";
  const showPreviewPane = isReadOnlyPreview || isSplitView;
  const canUndo = state.history.past.length > 0;
  const canRedo = state.history.future.length > 0;

  const stateRef = useRef(state);
  const onDraftChangeRef = useRef(onDraftChange);
  const lastSessionKeyRef = useRef(sessionKey);
  const suppressNextDraftEmitRef = useRef(false);

  const {
    focusBlockById,
    handleBlockLayout,
    registerRawInputRef,
    registerCodeInputRef,
    handleSelectionChange,
    consumeSelectionForBlock,
    forgetBlockLayout,
    resetTracking,
  } = useEditorFocusSelection({
    focusRequest: state.focusRequest,
    selectionRequest: state.selectionRequest,
  });

  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    onDraftChangeRef.current = onDraftChange;
  }, [onDraftChange]);

  useEffect(() => {
    if (sessionKey === lastSessionKeyRef.current) return;
    lastSessionKeyRef.current = sessionKey;
    resetTracking();
    suppressNextDraftEmitRef.current = true;
    dispatch({
      type: "RESET",
      markdown: initialValue,
      viewMode: resolvedDefaultMode,
    });
  }, [sessionKey, initialValue, resolvedDefaultMode, resetTracking]);

  useEffect(() => {
    toolbarBridge?.publish({
      activeFormats: state.activeFormats,
      viewMode: activeViewMode,
      canUndo,
      canRedo,
    });
  }, [toolbarBridge, state.activeFormats, activeViewMode, canUndo, canRedo]);

  useEffect(() => {
    if (state.revision === 0) return;
    if (suppressNextDraftEmitRef.current) {
      suppressNextDraftEmitRef.current = false;
      return;
    }
    onDraftChangeRef.current?.(serializeEditorBlocksToMarkdown(state.blocks));
  }, [state.blocks, state.revision]);

  useEffect(() => {
    if (activeViewMode === "preview") {
      Keyboard.dismiss();
    }
  }, [activeViewMode]);

  const applyToolbarAction = useCallback(
    (actionId: string) => {
      if (!editable || isReadOnlyPreview) return;
      const active = getActiveBlockFromState(stateRef.current);
      const isTextBlock =
        active.kind === "rich" ||
        active.kind === "quote" ||
        active.kind === "callout";

      const formatOp = TOOLBAR_FORMAT_OPS[actionId];
      if (formatOp) {
        if (!isTextBlock) return;
        dispatch({
          type: "APPLY_RAW_FORMAT",
          blockId: active.id,
          selection: consumeSelectionForBlock(active.id),
          op: formatOp,
        });
        return;
      }

      switch (actionId) {
        case "link":
          if (!isTextBlock) return;
          dispatch({
            type: "OPEN_MODAL",
            modal: {
              kind: "link",
              targetBlockId: active.id,
              text: "",
              href: "",
              isEdit: false,
              error: null,
            },
          });
          break;
        case "quote":
        case "callout":
        case "codeblock":
        case "websnippet":
          dispatch({ type: "INSERT_OR_TOGGLE_BLOCK", kind: actionId });
          break;
        case "video":
          dispatch({
            type: "OPEN_MODAL",
            modal: {
              kind: "video",
              targetBlockId: active.id,
              editVideoBlockId: null,
              src: "",
              error: null,
            },
          });
          break;
        case "math":
          dispatch({
            type: "OPEN_MODAL",
            modal: {
              kind: "math",
              targetBlockId: active.id,
              editMathBlockId: null,
              latex: "",
            },
          });
          break;
      }
    },
    [consumeSelectionForBlock, editable, isReadOnlyPreview],
  );

  const handleUndo = useCallback(() => dispatch({ type: "UNDO" }), []);
  const handleRedo = useCallback(() => dispatch({ type: "REDO" }), []);
  const handleChangeViewMode = useCallback(
    (mode: EditorViewMode) => dispatch({ type: "SET_VIEW_MODE", mode }),
    [],
  );

  useImperativeHandle(
    ref,
    () => ({
      applyToolbarAction,
      focus: () => focusBlockById(getActiveBlockFromState(stateRef.current).id),
      undo: handleUndo,
      redo: handleRedo,
      getMarkdown: () =>
        serializeEditorBlocksToMarkdown(stateRef.current.blocks),
      replaceContent: (markdown: string) =>
        dispatch({ type: "REPLACE_CONTENT", markdown }),
      setViewMode: handleChangeViewMode,
    }),
    [
      applyToolbarAction,
      focusBlockById,
      handleUndo,
      handleRedo,
      handleChangeViewMode,
    ],
  );

  const handleSaveLink = useCallback(() => {
    const modal = stateRef.current.activeModal;
    if (modal?.kind !== "link") return;
    dispatch({
      type: "SAVE_LINK",
      selection: consumeSelectionForBlock(modal.targetBlockId),
    });
  }, [consumeSelectionForBlock]);

  const handleUnwrapBlock = useCallback(
    (blockId: string) => {
      forgetBlockLayout(blockId);
      dispatch({ type: "UNWRAP_BLOCK", blockId });
    },
    [forgetBlockLayout],
  );

  const handleRemoveBlock = useCallback(
    (blockId: string) => {
      forgetBlockLayout(blockId);
      dispatch({ type: "REMOVE_BLOCK", blockId });
    },
    [forgetBlockLayout],
  );

  const blockCtx: BlockRendererContext = {
    courseId,
    editable,
    autoFocus,
    placeholder,
    minHeight,
    isDark,
    removeIconColor: isDark ? "#cbd5e1" : "#475569",
    palette,
    readerMarkdownStyle,
    openCalloutDropdownId: state.openCalloutDropdownId,
    registerRawInputRef,
    registerCodeInputRef,
    onBlockLayout: handleBlockLayout,
    onFocusBlock: (blockId, formats) =>
      dispatch({ type: "FOCUS_BLOCK", blockId, formats }),
    onSelectionChange: handleSelectionChange,
    onChangeTextBlock: (blockId, markdown) =>
      dispatch({ type: "UPDATE_TEXT_BLOCK", blockId, markdown }),
    onChangeCodeBlock: (blockId, patch, forceCheckpoint) =>
      dispatch({ type: "UPDATE_CODE_BLOCK", blockId, patch, forceCheckpoint }),
    onChangeWebSnippet: (blockId, files) =>
      dispatch({ type: "UPDATE_WEBSNIPPET_BLOCK", blockId, ...files }),
    onChangeCalloutType: (blockId, calloutType) =>
      dispatch({ type: "UPDATE_CALLOUT_TYPE", blockId, calloutType }),
    onToggleCalloutDropdown: (blockId) =>
      dispatch({ type: "TOGGLE_CALLOUT_DROPDOWN", blockId }),
    onUnwrapBlock: handleUnwrapBlock,
    onRemoveBlock: handleRemoveBlock,
    onOpenLanguagePicker: (blockId, currentLang) =>
      dispatch({
        type: "OPEN_MODAL",
        modal: { kind: "language", blockId, currentLang, query: "" },
      }),
    onEditMath: (blockId, latex) =>
      dispatch({
        type: "OPEN_MODAL",
        modal: {
          kind: "math",
          targetBlockId: null,
          editMathBlockId: blockId,
          latex,
        },
      }),
    onEditVideo: (blockId, src) =>
      dispatch({
        type: "OPEN_MODAL",
        modal: {
          kind: "video",
          targetBlockId: null,
          editVideoBlockId: blockId,
          src,
          error: null,
        },
      }),
  };

  const deferredSplitBlocks = useDeferredValue(
    isSplitView ? state.blocks : null,
  );
  const previewBlocks = isSplitView
    ? (deferredSplitBlocks ?? state.blocks)
    : state.blocks;

  const previewAst = useMemo(() => {
    if (!showPreviewPane) return null;
    const ast = editorBlocksToXmlAst(previewBlocks);
    return ast.children.length > 0 ? ast : null;
  }, [showPreviewPane, previewBlocks]);

  return (
    <View className="overflow-hidden rounded-xl border border-gray-300 bg-white dark:border-neutral-700 dark:bg-neutral-900">
      {!hideToolbar && (
        <RichContentToolbar
          activeFormats={state.activeFormats}
          onToolbarAction={applyToolbarAction}
          viewMode={activeViewMode}
          onChangeViewMode={handleChangeViewMode}
          allowSplitView={canSplitView}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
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
            <View
              key="editor-blocks"
              className="gap-y-2 p-3"
              style={{ minHeight }}
            >
              {state.blocks.map((block, index) =>
                renderEditorBlock(
                  block,
                  index,
                  state.blocks.length === 1,
                  blockCtx,
                ),
              )}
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

      <EditorActiveDialog
        activeModal={state.activeModal}
        isDark={isDark}
        mutedColor={palette.muted}
        markdownStyle={readerMarkdownStyle}
        dispatch={dispatch}
        onSaveLink={handleSaveLink}
      />
    </View>
  );
}
