import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { StyleSheet, View } from "react-native";

interface OverlayEntry {
  id: string;
  node: React.ReactNode;
  onDismiss?: () => void;
}

export interface ComposerOverlayContextValue {
  upsertOverlay: (
    id: string,
    node: React.ReactNode,
    onDismiss?: () => void,
  ) => void;
  removeOverlay: (id: string) => void;
}

export interface ComposerOverlayHostHandle {
  /** Dismisses the topmost active overlay if any, returning true if handled. */
  dismissTopOverlay: () => boolean;
}

const ComposerOverlayContext =
  createContext<ComposerOverlayContextValue | null>(null);

export function useComposerOverlay(): ComposerOverlayContextValue | null {
  return useContext(ComposerOverlayContext);
}

interface ComposerOverlayProviderProps {
  ref?: React.Ref<ComposerOverlayHostHandle>;
  children: React.ReactNode;
}

export function ComposerOverlayProvider({
  ref,
  children,
}: ComposerOverlayProviderProps) {
  const [entries, setEntries] = useState<OverlayEntry[]>([]);
  const entriesRef = useRef<OverlayEntry[]>(entries);

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  const upsertOverlay = useCallback(
    (id: string, node: React.ReactNode, onDismiss?: () => void) => {
      setEntries((prev) => {
        const idx = prev.findIndex((entry) => entry.id === id);
        if (idx === -1) {
          return [...prev, { id, node, onDismiss }];
        }
        const next = prev.slice();
        next[idx] = { id, node, onDismiss };
        return next;
      });
    },
    [],
  );

  const removeOverlay = useCallback((id: string) => {
    setEntries((prev) => {
      if (!prev.some((entry) => entry.id === id)) return prev;
      return prev.filter((entry) => entry.id !== id);
    });
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      dismissTopOverlay: () => {
        const current = entriesRef.current;
        if (current.length === 0) return false;
        const top = current[current.length - 1];
        top?.onDismiss?.();
        return true;
      },
    }),
    [],
  );

  const contextValue = useMemo<ComposerOverlayContextValue>(
    () => ({ upsertOverlay, removeOverlay }),
    [upsertOverlay, removeOverlay],
  );

  return (
    <ComposerOverlayContext.Provider value={contextValue}>
      {children}
      {entries.length > 0 && (
        <View
          pointerEvents="box-none"
          style={[StyleSheet.absoluteFill, { zIndex: 50, elevation: 20 }]}
        >
          {entries.map((entry) => (
            <View
              key={entry.id}
              pointerEvents="box-none"
              style={StyleSheet.absoluteFill}
            >
              {entry.node}
            </View>
          ))}
        </View>
      )}
    </ComposerOverlayContext.Provider>
  );
}

interface ComposerOverlayPortalProps {
  onDismiss?: () => void;
  children: React.ReactNode;
}

export function ComposerOverlayPortal({
  onDismiss,
  children,
}: ComposerOverlayPortalProps) {
  const ctx = useComposerOverlay();
  const id = useId();

  useLayoutEffect(() => {
    if (!ctx) return;
    ctx.upsertOverlay(id, children, onDismiss);
  }, [ctx, id, children, onDismiss]);

  useLayoutEffect(() => {
    if (!ctx) return;
    return () => {
      ctx.removeOverlay(id);
    };
  }, [ctx, id]);

  return null;
}
