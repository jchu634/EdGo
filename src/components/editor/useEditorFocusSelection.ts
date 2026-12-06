import type React from "react";
import { useCallback, useEffect, useRef } from "react";
import type { TextInput } from "react-native";
import type {
  FocusRequest,
  SelectionRequest,
  TextSelectionRange,
} from "@/src/lib/editorReducer";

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

export function useEditorFocusSelection(params: {
  focusRequest: FocusRequest | null;
  selectionRequest: SelectionRequest | null;
}) {
  const { focusRequest, selectionRequest } = params;

  const rawRefs = useRef(
    new Map<string, React.ComponentRef<typeof TextInput> | null>(),
  );
  const rawSelectionsRef = useRef(new Map<string, TextSelectionRange>());
  const codeRefs = useRef(
    new Map<string, React.ComponentRef<typeof TextInput> | null>(),
  );
  const laidOutBlockIdsRef = useRef(new Set<string>());
  const lastHandledFocusTokenRef = useRef(0);
  const pendingFocusRef = useRef<FocusRequest | null>(null);
  const lastHandledSelectionTokenRef = useRef(0);
  const cancelPendingFocusRef = useRef<(() => void) | null>(null);

  const focusBlockById = useCallback((targetId: string) => {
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
  }, []);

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
      if (pendingFocusRef.current?.blockId === blockId) {
        lastHandledFocusTokenRef.current = pendingFocusRef.current.token;
        pendingFocusRef.current = null;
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

  useEffect(() => {
    if (
      !focusRequest ||
      focusRequest.token === lastHandledFocusTokenRef.current
    )
      return;
    if (laidOutBlockIdsRef.current.has(focusRequest.blockId)) {
      lastHandledFocusTokenRef.current = focusRequest.token;
      pendingFocusRef.current = null;
      scheduleFocusAfterLayout(focusRequest.blockId);
    } else {
      pendingFocusRef.current = focusRequest;
    }
  }, [focusRequest, scheduleFocusAfterLayout]);

  useEffect(() => {
    if (
      !selectionRequest ||
      selectionRequest.token === lastHandledSelectionTokenRef.current
    ) {
      return;
    }
    lastHandledSelectionTokenRef.current = selectionRequest.token;
    rawSelectionsRef.current.set(selectionRequest.blockId, {
      start: selectionRequest.start,
      end: selectionRequest.end,
    });
    return scheduleNextFrame(() => {
      const rawInst = rawRefs.current.get(selectionRequest.blockId);
      if (!rawInst) return;
      if (!rawInst.isFocused?.()) {
        rawInst.focus();
      }
      rawInst.setSelection?.(selectionRequest.start, selectionRequest.end);
    });
  }, [selectionRequest]);

  const registerRawInputRef = useCallback(
    (blockId: string, inst: React.ComponentRef<typeof TextInput> | null) => {
      if (inst) rawRefs.current.set(blockId, inst);
      else rawRefs.current.delete(blockId);
    },
    [],
  );

  const registerCodeInputRef = useCallback(
    (blockId: string, inst: React.ComponentRef<typeof TextInput> | null) => {
      if (inst) codeRefs.current.set(blockId, inst);
      else codeRefs.current.delete(blockId);
    },
    [],
  );

  const handleSelectionChange = useCallback(
    (blockId: string, selection: TextSelectionRange) => {
      rawSelectionsRef.current.set(blockId, selection);
    },
    [],
  );

  const consumeSelectionForBlock = useCallback((blockId: string) => {
    const sel = rawSelectionsRef.current.get(blockId) ?? null;
    rawSelectionsRef.current.delete(blockId);
    return sel;
  }, []);

  const forgetBlockLayout = useCallback((blockId: string) => {
    laidOutBlockIdsRef.current.delete(blockId);
  }, []);

  const resetTracking = useCallback(() => {
    laidOutBlockIdsRef.current.clear();
    rawSelectionsRef.current.clear();
  }, []);

  return {
    focusBlockById,
    handleBlockLayout,
    registerRawInputRef,
    registerCodeInputRef,
    handleSelectionChange,
    consumeSelectionForBlock,
    forgetBlockLayout,
    resetTracking,
  };
}
