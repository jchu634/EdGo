import type { EdCalloutType } from "@/src/lib/document/registries";

export type EditorViewMode = "preview" | "raw" | "both";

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

export function areActiveFormatsEqual(
  a: ActiveFormats,
  b: ActiveFormats,
): boolean {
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

export interface EditorToolbarSnapshot {
  activeFormats: ActiveFormats;
  viewMode: EditorViewMode;
  canUndo: boolean;
  canRedo: boolean;
}

export interface EditorToolbarBridge {
  getSnapshot: () => EditorToolbarSnapshot;
  subscribe: (listener: () => void) => () => void;
  publish: (next: EditorToolbarSnapshot) => void;
}

export function createEditorToolbarBridge(
  initialViewMode: EditorViewMode,
): EditorToolbarBridge {
  let snapshot: EditorToolbarSnapshot = {
    activeFormats: EMPTY_ACTIVE_FORMATS,
    viewMode: initialViewMode,
    canUndo: false,
    canRedo: false,
  };
  const listeners = new Set<() => void>();

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish: (next) => {
      if (
        snapshot.viewMode === next.viewMode &&
        snapshot.canUndo === next.canUndo &&
        snapshot.canRedo === next.canRedo &&
        areActiveFormatsEqual(snapshot.activeFormats, next.activeFormats)
      ) {
        return;
      }
      snapshot = next;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

export interface RichContentEditorHandle {
  applyToolbarAction: (actionId: string) => void;
  focus: () => void;
  undo: () => void;
  redo: () => void;
  getMarkdown: () => string;
  replaceContent: (markdown: string) => void;
  setViewMode: (mode: EditorViewMode) => void;
}
