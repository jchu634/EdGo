import {
  type ActiveFormats,
  areActiveFormatsEqual,
  type EditorViewMode,
  EMPTY_ACTIVE_FORMATS,
} from "@/src/components/editor/types";
import { isLangRunnable } from "@/src/lib/codeRunner";
import {
  createBlockId,
  type EditorBlock,
  parseMarkdownToEditorBlocks,
  sanitizeUrl,
  sanitizeVideoUrl,
} from "@/src/lib/document/editorBlocks";
import type { EdCalloutType } from "@/src/lib/document/registries";
import {
  MAX_HISTORY_ENTRIES,
  shouldCheckpointTextEdit,
} from "@/src/lib/editorHistory";

export interface EditorBlocksHistory {
  past: EditorBlock[][];
  future: EditorBlock[][];
  lastCommitAt: number;
  lastEditedBlockId: string | null;
}

export interface LinkModalState {
  kind: "link";
  targetBlockId: string;
  text: string;
  href: string;
  isEdit: boolean;
  error: string | null;
}

export interface VideoModalState {
  kind: "video";
  targetBlockId: string | null;
  editVideoBlockId: string | null;
  src: string;
  error: string | null;
}

export interface MathModalState {
  kind: "math";
  targetBlockId: string | null;
  editMathBlockId: string | null;
  latex: string;
}

export interface LangModalState {
  kind: "language";
  blockId: string;
  currentLang: string;
  query: string;
}

export type EditorModalState =
  | LinkModalState
  | VideoModalState
  | MathModalState
  | LangModalState;

export interface FocusRequest {
  token: number;
  blockId: string;
}

export interface SelectionRequest {
  token: number;
  blockId: string;
  start: number;
  end: number;
}

export interface EditorState {
  blocks: EditorBlock[];
  history: EditorBlocksHistory;
  activeBlockId: string | null;
  activeFormats: ActiveFormats;
  activeModal: EditorModalState | null;
  openCalloutDropdownId: string | null;
  viewMode: EditorViewMode;
  focusRequest: FocusRequest | null;
  selectionRequest: SelectionRequest | null;
  nextRequestToken: number;
  revision: number;
}

export type TextSelectionRange = { start: number; end: number };

export type RawFormatOp =
  | {
      kind: "wrap";
      before: string;
      after: string;
      placeholder: string;
    }
  | {
      kind: "prefix";
      prefix: string;
      placeholder: string;
    };

export type EditorAction =
  | { type: "RESET"; markdown: string; viewMode?: EditorViewMode }
  | { type: "REPLACE_CONTENT"; markdown: string }
  | { type: "SET_VIEW_MODE"; mode: EditorViewMode }
  | { type: "FOCUS_BLOCK"; blockId: string; formats: ActiveFormats }
  | {
      type: "UPDATE_TEXT_BLOCK";
      blockId: string;
      markdown: string;
      forceCheckpoint?: boolean;
      now?: number;
    }
  | {
      type: "UPDATE_CODE_BLOCK";
      blockId: string;
      patch: Partial<{
        code: string;
        language: string;
        runnable: boolean;
        lineNumbers: boolean;
      }>;
      forceCheckpoint?: boolean;
      now?: number;
    }
  | {
      type: "UPDATE_WEBSNIPPET_BLOCK";
      blockId: string;
      html: string;
      css: string;
      js: string;
      forceCheckpoint?: boolean;
      now?: number;
    }
  | {
      type: "UPDATE_CALLOUT_TYPE";
      blockId: string;
      calloutType: EdCalloutType;
    }
  | { type: "TOGGLE_CALLOUT_DROPDOWN"; blockId: string | null }
  | {
      type: "APPLY_RAW_FORMAT";
      blockId: string;
      selection: TextSelectionRange | null;
      op: RawFormatOp;
    }
  | {
      type: "INSERT_OR_TOGGLE_BLOCK";
      kind: "quote" | "callout" | "codeblock" | "websnippet";
    }
  | { type: "UNWRAP_BLOCK"; blockId: string }
  | { type: "REMOVE_BLOCK"; blockId: string }
  | { type: "OPEN_MODAL"; modal: EditorModalState }
  | { type: "UPDATE_LINK_MODAL"; patch: Partial<Omit<LinkModalState, "kind">> }
  | {
      type: "UPDATE_VIDEO_MODAL";
      patch: Partial<Omit<VideoModalState, "kind">>;
    }
  | { type: "UPDATE_MATH_MODAL"; patch: Partial<Omit<MathModalState, "kind">> }
  | { type: "UPDATE_LANG_MODAL"; patch: Partial<Omit<LangModalState, "kind">> }
  | { type: "CLOSE_MODAL" }
  | { type: "SAVE_LINK"; selection: TextSelectionRange | null }
  | { type: "SAVE_VIDEO" }
  | { type: "SAVE_MATH" }
  | { type: "SELECT_LANGUAGE"; blockId: string; langCode: string }
  | { type: "UNDO" }
  | { type: "REDO" };

export function mergeAdjacentRichBlocks(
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

export function ensureTrailingRichBlock(blocks: EditorBlock[]): EditorBlock[] {
  const last = blocks[blocks.length - 1];
  if (last?.kind !== "rich") {
    return [
      ...blocks,
      { id: createBlockId("rich"), kind: "rich", markdown: "" },
    ];
  }
  return blocks;
}

export function insertBlockAtActive(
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

export function formatsForBlock(block: EditorBlock | undefined): ActiveFormats {
  if (!block) return EMPTY_ACTIVE_FORMATS;
  switch (block.kind) {
    case "quote":
      return { ...EMPTY_ACTIVE_FORMATS, quote: true };
    case "callout":
      return {
        ...EMPTY_ACTIVE_FORMATS,
        callout: true,
        calloutType: block.calloutType,
      };
    case "codeblock":
      return { ...EMPTY_ACTIVE_FORMATS, codeblock: true };
    case "websnippet":
      return { ...EMPTY_ACTIVE_FORMATS, websnippet: true };
    default:
      return EMPTY_ACTIVE_FORMATS;
  }
}

export function getActiveBlockFromState(state: EditorState): EditorBlock {
  const found = state.blocks.find((b) => b.id === state.activeBlockId);
  return found ?? state.blocks[state.blocks.length - 1];
}

export function createInitialEditorState(
  initialMarkdown: string,
  initialViewMode: EditorViewMode,
): EditorState {
  const blocks = ensureTrailingRichBlock(
    parseMarkdownToEditorBlocks(initialMarkdown),
  );
  return {
    blocks,
    history: {
      past: [],
      future: [],
      lastCommitAt: 0,
      lastEditedBlockId: null,
    },
    activeBlockId: blocks[blocks.length - 1]?.id ?? null,
    activeFormats: EMPTY_ACTIVE_FORMATS,
    activeModal: null,
    openCalloutDropdownId: null,
    viewMode: initialViewMode,
    focusRequest: null,
    selectionRequest: null,
    nextRequestToken: 1,
    revision: 0,
  };
}

function pushBlocksHistory(
  history: EditorBlocksHistory,
  prevBlocks: EditorBlock[],
  shouldCheckpoint: boolean,
  editedBlockId: string | null,
  forceCheckpoint: boolean,
  now: number,
): EditorBlocksHistory {
  if (!shouldCheckpoint) {
    return {
      ...history,
      future: [],
      lastCommitAt: now,
      lastEditedBlockId: editedBlockId,
    };
  }
  const nextPast = [...history.past, prevBlocks];
  if (nextPast.length > MAX_HISTORY_ENTRIES) {
    nextPast.splice(0, nextPast.length - MAX_HISTORY_ENTRIES);
  }
  return {
    past: nextPast,
    future: [],
    lastCommitAt: forceCheckpoint ? 0 : now,
    lastEditedBlockId: forceCheckpoint ? null : editedBlockId,
  };
}

function commitNormalizedBlocks(
  state: EditorState,
  rawBlocks: EditorBlock[],
  options?: {
    trackedBlockId?: string;
    activeBlockId?: string | null;
    activeFormats?: ActiveFormats;
    focusBlockId?: string | null;
    selectionRequest?: Omit<SelectionRequest, "token"> | null;
    activeModal?: EditorModalState | null;
    openCalloutDropdownId?: string | null;
  },
): { state: EditorState; trackedId: string | undefined } {
  const { blocks: merged, trackedId } = mergeAdjacentRichBlocks(
    rawBlocks,
    options?.trackedBlockId,
  );
  const normalized = ensureTrailingRichBlock(merged);
  let nextToken = state.nextRequestToken;
  let focusRequest = state.focusRequest;
  let selectionRequest = state.selectionRequest;

  if (options?.focusBlockId) {
    focusRequest = { token: nextToken, blockId: options.focusBlockId };
    nextToken += 1;
  }
  if (options?.selectionRequest) {
    selectionRequest = { token: nextToken, ...options.selectionRequest };
    nextToken += 1;
  }

  const nextState: EditorState = {
    ...state,
    blocks: normalized,
    history: pushBlocksHistory(
      state.history,
      state.blocks,
      true,
      null,
      true,
      0,
    ),
    activeBlockId:
      options?.activeBlockId !== undefined
        ? options.activeBlockId
        : state.activeBlockId,
    activeFormats: options?.activeFormats ?? state.activeFormats,
    activeModal:
      options?.activeModal !== undefined
        ? options.activeModal
        : state.activeModal,
    openCalloutDropdownId:
      options?.openCalloutDropdownId !== undefined
        ? options.openCalloutDropdownId
        : state.openCalloutDropdownId,
    focusRequest,
    selectionRequest,
    nextRequestToken: nextToken,
    revision: state.revision + 1,
  };

  return { state: nextState, trackedId };
}

function applyRawTextTransform(
  state: EditorState,
  blockId: string,
  selection: TextSelectionRange | null,
  transform: (
    text: string,
    clamped: TextSelectionRange,
  ) => { nextText: string; nextCursor: number },
  closeModal = false,
): EditorState {
  const target = state.blocks.find((b) => b.id === blockId);
  if (
    !target ||
    (target.kind !== "rich" &&
      target.kind !== "quote" &&
      target.kind !== "callout")
  ) {
    return closeModal ? { ...state, activeModal: null } : state;
  }

  const effectiveSel =
    selection ??
    (state.selectionRequest?.blockId === blockId
      ? {
          start: state.selectionRequest.start,
          end: state.selectionRequest.end,
        }
      : { start: target.markdown.length, end: target.markdown.length });

  const clampedStart = Math.max(
    0,
    Math.min(effectiveSel.start, target.markdown.length),
  );
  const clampedEnd = Math.max(
    clampedStart,
    Math.min(effectiveSel.end, target.markdown.length),
  );
  const { nextText, nextCursor } = transform(target.markdown, {
    start: clampedStart,
    end: clampedEnd,
  });

  const nextBlocks = state.blocks.map((b) =>
    b.id === blockId &&
    (b.kind === "rich" || b.kind === "quote" || b.kind === "callout")
      ? { ...b, markdown: nextText }
      : b,
  );

  return commitNormalizedBlocks(state, nextBlocks, {
    selectionRequest: { blockId, start: nextCursor, end: nextCursor },
    ...(closeModal ? { activeModal: null } : {}),
  }).state;
}

export function editorReducer(
  state: EditorState,
  action: EditorAction,
): EditorState {
  switch (action.type) {
    case "RESET": {
      const nextMode = action.viewMode ?? state.viewMode;
      const fresh = createInitialEditorState(action.markdown, nextMode);
      return {
        ...fresh,
        nextRequestToken: state.nextRequestToken,
        revision: state.revision + 1,
      };
    }

    case "REPLACE_CONTENT": {
      const nextBlocks = ensureTrailingRichBlock(
        parseMarkdownToEditorBlocks(action.markdown),
      );
      return {
        ...state,
        blocks: nextBlocks,
        history: pushBlocksHistory(
          state.history,
          state.blocks,
          true,
          null,
          true,
          0,
        ),
        activeBlockId: nextBlocks[nextBlocks.length - 1]?.id ?? null,
        activeFormats: EMPTY_ACTIVE_FORMATS,
        openCalloutDropdownId: null,
        revision: state.revision + 1,
      };
    }

    case "SET_VIEW_MODE": {
      if (state.viewMode === action.mode) return state;
      return {
        ...state,
        viewMode: action.mode,
        openCalloutDropdownId: null,
        activeFormats:
          action.mode === "preview"
            ? EMPTY_ACTIVE_FORMATS
            : state.activeFormats,
      };
    }

    case "FOCUS_BLOCK": {
      const sameBlock = state.activeBlockId === action.blockId;
      const sameFormats = areActiveFormatsEqual(
        state.activeFormats,
        action.formats,
      );
      if (sameBlock && sameFormats && state.openCalloutDropdownId === null) {
        return state;
      }
      return {
        ...state,
        activeBlockId: action.blockId,
        activeFormats: action.formats,
        openCalloutDropdownId: null,
      };
    }

    case "UPDATE_TEXT_BLOCK": {
      const target = state.blocks.find((b) => b.id === action.blockId);
      if (
        !target ||
        (target.kind !== "rich" &&
          target.kind !== "quote" &&
          target.kind !== "callout") ||
        target.markdown === action.markdown
      ) {
        return state;
      }
      const now = action.now ?? Date.now();
      const force = Boolean(action.forceCheckpoint);
      const shouldCheckpoint = shouldCheckpointTextEdit(
        target.markdown,
        action.markdown,
        {
          hasPast: state.history.past.length > 0,
          lastCommitAt:
            state.history.lastEditedBlockId === action.blockId
              ? state.history.lastCommitAt
              : 0,
          forceCheckpoint: force,
          now,
        },
      );
      const nextBlocks = state.blocks.map((b) =>
        b.id === action.blockId &&
        (b.kind === "rich" || b.kind === "quote" || b.kind === "callout")
          ? { ...b, markdown: action.markdown }
          : b,
      );
      return {
        ...state,
        blocks: nextBlocks,
        history: pushBlocksHistory(
          state.history,
          state.blocks,
          shouldCheckpoint,
          action.blockId,
          force,
          now,
        ),
        revision: state.revision + 1,
      };
    }

    case "UPDATE_CODE_BLOCK": {
      const target = state.blocks.find((b) => b.id === action.blockId);
      if (target?.kind !== "codeblock") return state;
      const nextCode = action.patch.code ?? target.code;
      const nextLanguage = action.patch.language ?? target.language;
      const nextRunnable = action.patch.runnable ?? target.runnable;
      const nextLineNumbers = action.patch.lineNumbers ?? target.lineNumbers;
      if (
        nextCode === target.code &&
        nextLanguage === target.language &&
        nextRunnable === target.runnable &&
        nextLineNumbers === target.lineNumbers
      ) {
        return state;
      }
      const metadataChanged =
        nextLanguage !== target.language ||
        nextRunnable !== target.runnable ||
        nextLineNumbers !== target.lineNumbers;
      const force = Boolean(action.forceCheckpoint) || metadataChanged;
      const now = action.now ?? Date.now();
      const shouldCheckpoint = force
        ? true
        : shouldCheckpointTextEdit(target.code, nextCode, {
            hasPast: state.history.past.length > 0,
            lastCommitAt:
              state.history.lastEditedBlockId === action.blockId
                ? state.history.lastCommitAt
                : 0,
            forceCheckpoint: false,
            now,
          });
      const nextBlocks = state.blocks.map((b) =>
        b.id === action.blockId && b.kind === "codeblock"
          ? {
              ...b,
              code: nextCode,
              language: nextLanguage,
              runnable: nextRunnable,
              lineNumbers: nextLineNumbers,
            }
          : b,
      );
      return {
        ...state,
        blocks: nextBlocks,
        history: pushBlocksHistory(
          state.history,
          state.blocks,
          shouldCheckpoint,
          action.blockId,
          force,
          now,
        ),
        revision: state.revision + 1,
      };
    }

    case "UPDATE_WEBSNIPPET_BLOCK": {
      const target = state.blocks.find((b) => b.id === action.blockId);
      if (target?.kind !== "websnippet") return state;
      if (
        target.html === action.html &&
        target.css === action.css &&
        target.js === action.js
      ) {
        return state;
      }
      const prevCombined = `${target.html}\0${target.css}\0${target.js}`;
      const nextCombined = `${action.html}\0${action.css}\0${action.js}`;
      const now = action.now ?? Date.now();
      const force = Boolean(action.forceCheckpoint);
      const shouldCheckpoint = shouldCheckpointTextEdit(
        prevCombined,
        nextCombined,
        {
          hasPast: state.history.past.length > 0,
          lastCommitAt:
            state.history.lastEditedBlockId === action.blockId
              ? state.history.lastCommitAt
              : 0,
          forceCheckpoint: force,
          now,
        },
      );
      const nextBlocks = state.blocks.map((b) =>
        b.id === action.blockId && b.kind === "websnippet"
          ? { ...b, html: action.html, css: action.css, js: action.js }
          : b,
      );
      return {
        ...state,
        blocks: nextBlocks,
        history: pushBlocksHistory(
          state.history,
          state.blocks,
          shouldCheckpoint,
          action.blockId,
          force,
          now,
        ),
        revision: state.revision + 1,
      };
    }

    case "UPDATE_CALLOUT_TYPE": {
      const target = state.blocks.find((b) => b.id === action.blockId);
      if (target?.kind !== "callout") return state;
      const nextBlocks = state.blocks.map((b) =>
        b.id === action.blockId && b.kind === "callout"
          ? { ...b, calloutType: action.calloutType }
          : b,
      );
      const nextFormats =
        state.activeBlockId === action.blockId
          ? {
              ...state.activeFormats,
              callout: true,
              calloutType: action.calloutType,
            }
          : state.activeFormats;
      return commitNormalizedBlocks(state, nextBlocks, {
        activeFormats: nextFormats,
        openCalloutDropdownId: null,
      }).state;
    }

    case "TOGGLE_CALLOUT_DROPDOWN": {
      const nextId =
        action.blockId === null
          ? null
          : state.openCalloutDropdownId === action.blockId
            ? null
            : action.blockId;
      if (nextId === state.openCalloutDropdownId) return state;
      return { ...state, openCalloutDropdownId: nextId };
    }

    case "APPLY_RAW_FORMAT": {
      const { op } = action;
      return applyRawTextTransform(
        state,
        action.blockId,
        action.selection,
        (text, sel) => {
          const selected = text.slice(sel.start, sel.end);
          if (op.kind === "wrap") {
            const inner = selected.length > 0 ? selected : op.placeholder;
            const inserted = `${op.before}${inner}${op.after}`;
            return {
              nextText:
                text.slice(0, sel.start) + inserted + text.slice(sel.end),
              nextCursor: sel.start + inserted.length,
            };
          }
          const needsNewline = sel.start > 0 && text[sel.start - 1] !== "\n";
          const lead = needsNewline ? "\n" : "";
          const inner = selected.length > 0 ? selected : op.placeholder;
          const inserted = `${lead}${op.prefix}${inner}`;
          return {
            nextText: text.slice(0, sel.start) + inserted + text.slice(sel.end),
            nextCursor: sel.start + inserted.length,
          };
        },
      );
    }

    case "UNWRAP_BLOCK": {
      const targetIdx = state.blocks.findIndex((b) => b.id === action.blockId);
      const target = targetIdx >= 0 ? state.blocks[targetIdx] : undefined;
      if (!target) return state;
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
        return state;
      }

      const rawNext = state.blocks.map((b) =>
        b.id === action.blockId ? replacement : b,
      );
      const { blocks: merged, trackedId } = mergeAdjacentRichBlocks(
        rawNext,
        replacement.id,
      );
      const normalized = ensureTrailingRichBlock(merged);
      const focusTarget =
        (trackedId ? normalized.find((b) => b.id === trackedId) : undefined) ??
        normalized.find((b) => b.id === replacement.id) ??
        normalized[Math.min(targetIdx, normalized.length - 1)];
      const focusId = focusTarget?.id ?? null;

      return {
        ...state,
        blocks: normalized,
        history: pushBlocksHistory(
          state.history,
          state.blocks,
          true,
          null,
          true,
          0,
        ),
        activeBlockId: focusId,
        activeFormats: EMPTY_ACTIVE_FORMATS,
        openCalloutDropdownId:
          state.openCalloutDropdownId === action.blockId
            ? null
            : state.openCalloutDropdownId,
        focusRequest: focusId
          ? { token: state.nextRequestToken, blockId: focusId }
          : state.focusRequest,
        nextRequestToken: focusId
          ? state.nextRequestToken + 1
          : state.nextRequestToken,
        revision: state.revision + 1,
      };
    }

    case "REMOVE_BLOCK": {
      const removedIdx = state.blocks.findIndex((b) => b.id === action.blockId);
      if (removedIdx === -1) return state;
      const rawNext = state.blocks.filter((b) => b.id !== action.blockId);
      const { blocks: merged } = mergeAdjacentRichBlocks(rawNext);
      const normalized = ensureTrailingRichBlock(merged);
      const fallbackIdx = Math.min(removedIdx, normalized.length - 1);
      return {
        ...state,
        blocks: normalized,
        history: pushBlocksHistory(
          state.history,
          state.blocks,
          true,
          null,
          true,
          0,
        ),
        activeBlockId: normalized[fallbackIdx]?.id ?? null,
        activeFormats: EMPTY_ACTIVE_FORMATS,
        openCalloutDropdownId:
          state.openCalloutDropdownId === action.blockId
            ? null
            : state.openCalloutDropdownId,
        revision: state.revision + 1,
      };
    }

    case "INSERT_OR_TOGGLE_BLOCK": {
      const active = getActiveBlockFromState(state);
      if (active.kind === action.kind && action.kind !== "websnippet") {
        return editorReducer(state, {
          type: "UNWRAP_BLOCK",
          blockId: active.id,
        });
      }

      const newBlock: EditorBlock =
        action.kind === "quote"
          ? { id: createBlockId("quote"), kind: "quote", markdown: "" }
          : action.kind === "callout"
            ? {
                id: createBlockId("callout"),
                kind: "callout",
                calloutType: "info",
                markdown: "",
              }
            : action.kind === "websnippet"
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
        state.blocks.findIndex((b) => b.id === active.id),
      );
      const rawNext = insertBlockAtActive(state.blocks, idx, newBlock);
      return commitNormalizedBlocks(state, rawNext, {
        activeBlockId: newBlock.id,
        activeFormats: formatsForBlock(newBlock),
        focusBlockId: newBlock.id,
        openCalloutDropdownId: null,
      }).state;
    }

    case "OPEN_MODAL":
      return { ...state, activeModal: action.modal };

    case "CLOSE_MODAL":
      return state.activeModal === null
        ? state
        : { ...state, activeModal: null };

    case "UPDATE_LINK_MODAL":
      if (state.activeModal?.kind !== "link") return state;
      return {
        ...state,
        activeModal: { ...state.activeModal, ...action.patch },
      };

    case "UPDATE_VIDEO_MODAL":
      if (state.activeModal?.kind !== "video") return state;
      return {
        ...state,
        activeModal: { ...state.activeModal, ...action.patch },
      };

    case "UPDATE_MATH_MODAL":
      if (state.activeModal?.kind !== "math") return state;
      return {
        ...state,
        activeModal: { ...state.activeModal, ...action.patch },
      };

    case "UPDATE_LANG_MODAL":
      if (state.activeModal?.kind !== "language") return state;
      return {
        ...state,
        activeModal: { ...state.activeModal, ...action.patch },
      };

    case "SAVE_LINK": {
      if (state.activeModal?.kind !== "link") return state;
      const modal = state.activeModal;
      let rawHref = modal.href.trim();
      if (
        rawHref &&
        !/^[a-z][a-z0-9+.-]*:/i.test(rawHref) &&
        !rawHref.includes(" ")
      ) {
        rawHref = `https://${rawHref}`;
      }
      const safe = sanitizeUrl(rawHref);
      if (!safe) {
        return {
          ...state,
          activeModal: {
            ...modal,
            error: "Enter a valid http://, https://, or mailto: URL.",
          },
        };
      }
      const label = modal.text.trim() || safe;
      return applyRawTextTransform(
        state,
        modal.targetBlockId,
        action.selection,
        (text, sel) => {
          const inserted = `[${label}](${safe})`;
          return {
            nextText: text.slice(0, sel.start) + inserted + text.slice(sel.end),
            nextCursor: sel.start + inserted.length,
          };
        },
        true,
      );
    }

    case "SAVE_VIDEO": {
      if (state.activeModal?.kind !== "video") return state;
      const modal = state.activeModal;
      let rawSrc = modal.src.trim();
      if (rawSrc && !/^https?:\/\//i.test(rawSrc) && !rawSrc.includes(" ")) {
        rawSrc = `https://${rawSrc}`;
      }
      const safe = sanitizeVideoUrl(rawSrc);
      if (!safe) {
        return {
          ...state,
          activeModal: {
            ...modal,
            error: "Enter a valid https:// video URL.",
          },
        };
      }

      if (modal.editVideoBlockId) {
        const nextBlocks = state.blocks.map((b) =>
          b.id === modal.editVideoBlockId && b.kind === "video"
            ? { ...b, src: safe }
            : b,
        );
        return commitNormalizedBlocks(state, nextBlocks, { activeModal: null })
          .state;
      }

      const foundIdx = state.blocks.findIndex(
        (b) => b.id === modal.targetBlockId,
      );
      const idx = foundIdx >= 0 ? foundIdx : state.blocks.length - 1;
      const videoBlock: EditorBlock = {
        id: createBlockId("video"),
        kind: "video",
        src: safe,
      };
      const rawNext = insertBlockAtActive(state.blocks, idx, videoBlock);
      const result = commitNormalizedBlocks(state, rawNext, {
        activeModal: null,
      }).state;
      const videoIdx = result.blocks.findIndex((b) => b.id === videoBlock.id);
      const afterBlock =
        result.blocks[videoIdx + 1] ?? result.blocks[result.blocks.length - 1];
      return {
        ...result,
        activeBlockId: afterBlock?.id ?? null,
      };
    }

    case "SAVE_MATH": {
      if (state.activeModal?.kind !== "math") return state;
      const modal = state.activeModal;
      const trimmed = modal.latex.trim();
      if (!trimmed) {
        if (modal.editMathBlockId) {
          const removed = editorReducer(state, {
            type: "REMOVE_BLOCK",
            blockId: modal.editMathBlockId,
          });
          return { ...removed, activeModal: null };
        }
        return { ...state, activeModal: null };
      }

      if (modal.editMathBlockId) {
        const nextBlocks = state.blocks.map((b) =>
          b.id === modal.editMathBlockId && b.kind === "math"
            ? { ...b, latex: trimmed }
            : b,
        );
        return commitNormalizedBlocks(state, nextBlocks, { activeModal: null })
          .state;
      }

      const foundIdx = state.blocks.findIndex(
        (b) => b.id === modal.targetBlockId,
      );
      const idx = foundIdx >= 0 ? foundIdx : state.blocks.length - 1;
      const mathBlock: EditorBlock = {
        id: createBlockId("math"),
        kind: "math",
        latex: trimmed,
      };
      const rawNext = insertBlockAtActive(state.blocks, idx, mathBlock);
      const result = commitNormalizedBlocks(state, rawNext, {
        activeModal: null,
      }).state;
      const mathIdx = result.blocks.findIndex((b) => b.id === mathBlock.id);
      const afterBlock =
        result.blocks[mathIdx + 1] ?? result.blocks[result.blocks.length - 1];
      return {
        ...result,
        activeBlockId: afterBlock?.id ?? null,
      };
    }

    case "SELECT_LANGUAGE": {
      const nextLang = action.langCode === "txt" ? "" : action.langCode;
      const nextBlocks = state.blocks.map((b) =>
        b.id === action.blockId && b.kind === "codeblock"
          ? {
              ...b,
              language: nextLang,
              runnable: isLangRunnable(nextLang) ? b.runnable : false,
            }
          : b,
      );
      return commitNormalizedBlocks(state, nextBlocks, { activeModal: null })
        .state;
    }

    case "UNDO": {
      if (state.history.past.length === 0) return state;
      const previous = state.history.past[state.history.past.length - 1];
      const activeExists = previous.some((b) => b.id === state.activeBlockId);
      const nextActiveId = activeExists
        ? state.activeBlockId
        : (previous[previous.length - 1]?.id ?? null);
      const nextActiveBlock = previous.find((b) => b.id === nextActiveId);
      return {
        ...state,
        blocks: previous,
        history: {
          past: state.history.past.slice(0, -1),
          future: [state.blocks, ...state.history.future],
          lastCommitAt: 0,
          lastEditedBlockId: null,
        },
        activeBlockId: nextActiveId,
        activeFormats: formatsForBlock(nextActiveBlock),
        openCalloutDropdownId: null,
        revision: state.revision + 1,
      };
    }

    case "REDO": {
      if (state.history.future.length === 0) return state;
      const [next, ...restFuture] = state.history.future;
      const activeExists = next.some((b) => b.id === state.activeBlockId);
      const nextActiveId = activeExists
        ? state.activeBlockId
        : (next[next.length - 1]?.id ?? null);
      const nextActiveBlock = next.find((b) => b.id === nextActiveId);
      return {
        ...state,
        blocks: next,
        history: {
          past: [...state.history.past, state.blocks],
          future: restFuture,
          lastCommitAt: 0,
          lastEditedBlockId: null,
        },
        activeBlockId: nextActiveId,
        activeFormats: formatsForBlock(nextActiveBlock),
        openCalloutDropdownId: null,
        revision: state.revision + 1,
      };
    }
  }
}
