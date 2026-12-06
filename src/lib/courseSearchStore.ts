import { useSyncExternalStore } from "react";

export interface CourseSearchState {
  readonly searchQuery: string | null;
  readonly searchCourseId: number | null;
  readonly searchSort: string;
}

const INITIAL_STATE: CourseSearchState = {
  searchQuery: null,
  searchCourseId: null,
  searchSort: "relevance",
};

let state: CourseSearchState = INITIAL_STATE;
const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCourseSearchSnapshot(): CourseSearchState {
  return state;
}

export function setCourseSearchQuery(
  courseId: number,
  query: string | null,
  sort?: string,
): void {
  const nextQuery = query;
  const nextCourseId = query ? courseId : null;
  const nextSort = sort ?? state.searchSort;

  if (
    state.searchQuery === nextQuery &&
    state.searchCourseId === nextCourseId &&
    state.searchSort === nextSort
  ) {
    return;
  }

  state = {
    searchQuery: nextQuery,
    searchCourseId: nextCourseId,
    searchSort: nextSort,
  };
  emitChange();
}

export function clearCourseSearch(): void {
  if (state.searchQuery === null && state.searchCourseId === null) {
    return;
  }
  state = {
    ...state,
    searchQuery: null,
    searchCourseId: null,
  };
  emitChange();
}

export function resetCourseSearchStore(): void {
  if (state === INITIAL_STATE) return;
  state = INITIAL_STATE;
  emitChange();
}

export interface SearchQueryHandle extends CourseSearchState {
  setSearchQuery: (courseId: number, q: string | null, sort?: string) => void;
  clearSearch: () => void;
}

export function useSearchQuery(): SearchQueryHandle {
  const snapshot = useSyncExternalStore(
    subscribe,
    getCourseSearchSnapshot,
    getCourseSearchSnapshot,
  );
  return {
    ...snapshot,
    setSearchQuery: setCourseSearchQuery,
    clearSearch: clearCourseSearch,
  };
}
