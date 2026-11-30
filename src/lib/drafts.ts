import { getDraftsStore } from "@/src/lib/storage";

export type DraftKind =
  | "new-thread"
  | "edit-thread"
  | "new-comment"
  | "edit-comment";

export type EditorMode = "markdown" | "xml";
export type ThreadPostType = "question" | "post" | "announcement";
export type CommentPostType = "comment" | "answer";

interface BaseDraft {
  key: string;
  kind: DraftKind;
  courseId: number;
  body: string;
  editorMode: EditorMode;
  updatedAt: number;
}

export interface NewThreadDraft extends BaseDraft {
  kind: "new-thread";
  draftId: string;
  threadType: ThreadPostType;
  title: string;
  category: string;
  subcategory: string;
  subsubcategory: string;
  isPrivate: boolean;
  isAnonymous: boolean;
  isPinned: boolean;
  isMegathread: boolean;
  anonymousComments: boolean;
}

export interface EditThreadDraft extends BaseDraft {
  kind: "edit-thread";
  threadId: number;
  threadNumber: number;
  threadType: ThreadPostType;
  title: string;
  category: string;
  subcategory: string;
  subsubcategory: string;
  isPrivate: boolean;
  isAnonymous: boolean;
  isPinned: boolean;
  isMegathread: boolean;
  anonymousComments: boolean;
}

export interface NewCommentDraft extends BaseDraft {
  kind: "new-comment";
  threadId: number;
  threadNumber: number;
  threadTitle: string;
  parentCommentId: number | null;
  parentAuthorName?: string | null;
  commentType: CommentPostType;
  isAnonymous: boolean;
  isPrivate: boolean;
}

export interface EditCommentDraft extends BaseDraft {
  kind: "edit-comment";
  threadId: number;
  threadNumber: number;
  threadTitle: string;
  commentId: number;
  commentType: CommentPostType;
  isAnonymous: boolean;
  isPrivate: boolean;
}

export type Draft =
  | NewThreadDraft
  | EditThreadDraft
  | NewCommentDraft
  | EditCommentDraft;

export interface DraftKeyValueStore {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): unknown;
  getAllKeys(): string[];
}

const DRAFT_PREFIX = "draft:";

let storeOverride: DraftKeyValueStore | null = null;
const listeners = new Set<() => void>();

export function setDraftsStoreForTesting(
  store: DraftKeyValueStore | null,
): void {
  storeOverride = store;
}

function getStore(): DraftKeyValueStore | null {
  if (storeOverride) return storeOverride;
  try {
    return getDraftsStore();
  } catch {
    return null;
  }
}

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch (err) {
      console.warn("[drafts] listener threw:", err);
    }
  }
}

export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function createDraftId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function makeNewThreadDraftKey(
  courseId: number,
  draftId: string,
): string {
  return `${DRAFT_PREFIX}new-thread:${courseId}:${draftId}`;
}

export function makeEditThreadDraftKey(
  courseId: number,
  threadId: number,
): string {
  return `${DRAFT_PREFIX}edit-thread:${courseId}:${threadId}`;
}

export function makeNewCommentDraftKey(
  courseId: number,
  threadId: number,
  parentCommentId: number | null = null,
): string {
  return `${DRAFT_PREFIX}new-comment:${courseId}:${threadId}:${parentCommentId ?? "root"}`;
}

export function makeEditCommentDraftKey(
  courseId: number,
  threadId: number,
  commentId: number,
): string {
  return `${DRAFT_PREFIX}edit-comment:${courseId}:${threadId}:${commentId}`;
}

function isValidDraft(val: unknown): val is Draft {
  if (!val || typeof val !== "object") return false;
  const obj = val as Record<string, unknown>;
  if (
    typeof obj.key !== "string" ||
    typeof obj.courseId !== "number" ||
    typeof obj.body !== "string" ||
    typeof obj.updatedAt !== "number" ||
    (obj.editorMode !== "markdown" && obj.editorMode !== "xml")
  ) {
    return false;
  }
  switch (obj.kind) {
    case "new-thread":
      return typeof obj.draftId === "string" && typeof obj.title === "string";
    case "edit-thread":
      return (
        typeof obj.threadId === "number" &&
        typeof obj.threadNumber === "number" &&
        typeof obj.title === "string"
      );
    case "new-comment":
      return (
        typeof obj.threadId === "number" &&
        typeof obj.threadNumber === "number" &&
        (obj.parentCommentId === null ||
          typeof obj.parentCommentId === "number")
      );
    case "edit-comment":
      return (
        typeof obj.threadId === "number" &&
        typeof obj.threadNumber === "number" &&
        typeof obj.commentId === "number"
      );
    default:
      return false;
  }
}

export function getDraft(key: string): Draft | null {
  const store = getStore();
  if (!store) return null;
  const raw = store.getString(key);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isValidDraft(parsed)) {
      return parsed;
    }
    store.remove(key);
    return null;
  } catch {
    store.remove(key);
    return null;
  }
}

export function saveDraft(draft: Draft): void {
  const store = getStore();
  if (!store) return;
  const toSave: Draft = {
    ...draft,
    updatedAt: draft.updatedAt || Date.now(),
  };
  store.set(toSave.key, JSON.stringify(toSave));
  notifyListeners();
}

export function deleteDraft(key: string): void {
  const store = getStore();
  if (!store) return;
  const existed = store.getString(key) !== undefined;
  store.remove(key);
  if (existed) {
    notifyListeners();
  }
}

export function listAllDrafts(): Draft[] {
  const store = getStore();
  if (!store) return [];
  const keys = store.getAllKeys().filter((k) => k.startsWith(DRAFT_PREFIX));
  const drafts: Draft[] = [];
  for (const key of keys) {
    const draft = getDraft(key);
    if (draft) {
      drafts.push(draft);
    }
  }
  drafts.sort((a, b) => b.updatedAt - a.updatedAt);
  return drafts;
}

export function listCourseDrafts(courseId: number): Draft[] {
  return listAllDrafts().filter((d) => d.courseId === courseId);
}

export function listThreadDrafts(courseId: number, threadId: number): Draft[] {
  return listCourseDrafts(courseId).filter(
    (d) =>
      (d.kind === "edit-thread" ||
        d.kind === "new-comment" ||
        d.kind === "edit-comment") &&
      d.threadId === threadId,
  );
}

export function clearCourseDrafts(courseId: number): void {
  const drafts = listCourseDrafts(courseId);
  if (drafts.length === 0) return;
  const store = getStore();
  if (!store) return;
  for (const d of drafts) {
    store.remove(d.key);
  }
  notifyListeners();
}

export function clearAllDrafts(): void {
  const drafts = listAllDrafts();
  if (drafts.length === 0) return;
  const store = getStore();
  if (!store) return;
  for (const d of drafts) {
    store.remove(d.key);
  }
  notifyListeners();
}
