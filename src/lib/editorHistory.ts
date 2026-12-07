export interface EditorHistoryState {
  past: string[];
  present: string;
  future: string[];
  lastCommitAt: number;
}

export const MAX_HISTORY_ENTRIES = 100;
const COALESCE_WINDOW_MS = 800;

export function createEditorHistory(initialValue: string): EditorHistoryState {
  return {
    past: [],
    present: initialValue,
    future: [],
    lastCommitAt: 0,
  };
}

function findSingleInsertedChar(prev: string, next: string): string | null {
  if (next.length - prev.length !== 1) return null;
  let prefix = 0;
  while (
    prefix < prev.length &&
    prev.charCodeAt(prefix) === next.charCodeAt(prefix)
  ) {
    prefix += 1;
  }
  for (let i = prefix; i < prev.length; i += 1) {
    if (prev.charCodeAt(i) !== next.charCodeAt(i + 1)) {
      return null;
    }
  }
  return next[prefix] ?? null;
}

function isSingleCharDeletion(prev: string, next: string): boolean {
  if (prev.length - next.length !== 1) return false;
  let prefix = 0;
  while (
    prefix < next.length &&
    prev.charCodeAt(prefix) === next.charCodeAt(prefix)
  ) {
    prefix += 1;
  }
  for (let i = prefix; i < next.length; i += 1) {
    if (prev.charCodeAt(i + 1) !== next.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

export function shouldCheckpointTextEdit(
  prev: string,
  next: string,
  options: {
    hasPast: boolean;
    lastCommitAt: number;
    forceCheckpoint?: boolean;
    now: number;
  },
): boolean {
  const insertedChar = findSingleInsertedChar(prev, next);
  const isSingleCharEdit =
    insertedChar !== null || isSingleCharDeletion(prev, next);
  const insertedBoundary = insertedChar !== null && /[\s\n]/.test(insertedChar);

  return (
    Boolean(options.forceCheckpoint) ||
    !options.hasPast ||
    options.lastCommitAt === 0 ||
    options.now - options.lastCommitAt > COALESCE_WINDOW_MS ||
    !isSingleCharEdit ||
    insertedBoundary
  );
}

export function pushEditorHistory(
  state: EditorHistoryState,
  nextValue: string,
  options?: { forceCheckpoint?: boolean; now?: number },
): EditorHistoryState {
  if (nextValue === state.present) {
    return state;
  }

  const now = options?.now ?? Date.now();
  const forceCheckpoint = Boolean(options?.forceCheckpoint);
  const shouldCheckpoint = shouldCheckpointTextEdit(state.present, nextValue, {
    hasPast: state.past.length > 0,
    lastCommitAt: state.lastCommitAt,
    forceCheckpoint,
    now,
  });

  if (!shouldCheckpoint) {
    return {
      ...state,
      present: nextValue,
      future: [],
      lastCommitAt: now,
    };
  }

  const nextPast = [...state.past, state.present];
  if (nextPast.length > MAX_HISTORY_ENTRIES) {
    nextPast.splice(0, nextPast.length - MAX_HISTORY_ENTRIES);
  }

  return {
    past: nextPast,
    present: nextValue,
    future: [],
    lastCommitAt: forceCheckpoint ? 0 : now,
  };
}

export function undoEditorHistory(
  state: EditorHistoryState,
): EditorHistoryState {
  if (state.past.length === 0) {
    return state;
  }
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
    lastCommitAt: 0,
  };
}

export function redoEditorHistory(
  state: EditorHistoryState,
): EditorHistoryState {
  if (state.future.length === 0) {
    return state;
  }
  const [next, ...restFuture] = state.future;
  return {
    past: [...state.past, state.present],
    present: next,
    future: restFuture,
    lastCommitAt: 0,
  };
}
