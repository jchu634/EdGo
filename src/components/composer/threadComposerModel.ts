import {
  formatThreadTypeLabel,
  normalizeThreadType,
} from "@/src/components/composer/ThreadComposerFields";
import type { ComposerSessionInit } from "@/src/components/composer/useComposerController";
import type { ConfirmDialogConfig } from "@/src/components/Dialog";
import {
  createDraftId,
  type EditThreadDraft,
  getDraft,
  makeEditThreadDraftKey,
  type NewThreadDraft,
  type ThreadPostType,
} from "@/src/lib/drafts";
import type { PostThreadParams } from "@/src/lib/mutations";
import type { NormalizedCategory } from "@/src/lib/schema";
import type { ThreadDetail } from "@/src/lib/thread-detail";

export interface ThreadFormValues {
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

export interface ThreadFormSeed extends ThreadFormValues {
  session: ComposerSessionInit;
}

export function buildThreadFormSeed(params: {
  mode: "create" | "edit";
  courseId: number;
  existingThread: ThreadDetail | null;
  initialCreateDraft: NewThreadDraft | null;
  initialCategoryProp?: string;
  originalMarkdown: string;
  privateThreadsOnly: boolean;
  categoryUnselected: boolean;
  categories: readonly NormalizedCategory[];
  staff: boolean;
}): ThreadFormSeed {
  const {
    mode,
    courseId,
    existingThread,
    initialCreateDraft,
    initialCategoryProp,
    originalMarkdown,
    privateThreadsOnly,
    categoryUnselected,
    categories,
    staff,
  } = params;

  if (mode === "create") {
    const draftId = initialCreateDraft?.draftId ?? createDraftId();
    if (initialCreateDraft) {
      return {
        draftId,
        threadType: initialCreateDraft.threadType,
        title: initialCreateDraft.title,
        category: initialCreateDraft.category,
        subcategory: initialCreateDraft.subcategory,
        subsubcategory: initialCreateDraft.subsubcategory,
        isPrivate: privateThreadsOnly ? true : initialCreateDraft.isPrivate,
        isAnonymous: initialCreateDraft.isAnonymous,
        isPinned: initialCreateDraft.isPinned,
        isMegathread: initialCreateDraft.isMegathread,
        anonymousComments: initialCreateDraft.anonymousComments,
        session: {
          initialBody: initialCreateDraft.body,
          restoredFromDraft: true,
          draftSavedAt: initialCreateDraft.updatedAt,
          hasBodyDiff: false,
        },
      };
    }

    const defaultCat =
      initialCategoryProp ??
      (!categoryUnselected && categories.length > 0 ? categories[0].name : "");
    return {
      draftId,
      threadType: "question",
      title: "",
      category: defaultCat,
      subcategory: "",
      subsubcategory: "",
      isPrivate: privateThreadsOnly,
      isAnonymous: false,
      isPinned: false,
      isMegathread: false,
      anonymousComments: false,
      session: {
        initialBody: "",
        restoredFromDraft: false,
        draftSavedAt: null,
        hasBodyDiff: false,
      },
    };
  }

  if (existingThread) {
    const lockedType = normalizeThreadType(existingThread.type);
    const lockedPrivate = Boolean(existingThread.is_private);
    const lockedAnonymous = existingThread.is_anonymous;
    const existingDraft = getDraft(
      makeEditThreadDraftKey(courseId, existingThread.id),
    );
    if (existingDraft && existingDraft.kind === "edit-thread") {
      return {
        draftId: "",
        threadType: lockedType,
        title: existingDraft.title,
        category: existingDraft.category,
        subcategory: existingDraft.subcategory,
        subsubcategory: existingDraft.subsubcategory,
        isPrivate: lockedPrivate,
        isAnonymous: lockedAnonymous,
        isPinned: staff ? existingDraft.isPinned : existingThread.is_pinned,
        isMegathread: staff
          ? existingDraft.isMegathread
          : Boolean(existingThread.is_megathread),
        anonymousComments: staff
          ? existingDraft.anonymousComments
          : Boolean(existingThread.anonymous_comments),
        session: {
          initialBody: existingDraft.body,
          restoredFromDraft: true,
          draftSavedAt: existingDraft.updatedAt,
          hasBodyDiff: existingDraft.body !== originalMarkdown,
        },
      };
    }

    return {
      draftId: "",
      threadType: lockedType,
      title: existingThread.title,
      category: existingThread.category,
      subcategory: existingThread.subcategory,
      subsubcategory: existingThread.subsubcategory,
      isPrivate: lockedPrivate,
      isAnonymous: lockedAnonymous,
      isPinned: existingThread.is_pinned,
      isMegathread: Boolean(existingThread.is_megathread),
      anonymousComments: Boolean(existingThread.anonymous_comments),
      session: {
        initialBody: originalMarkdown,
        restoredFromDraft: false,
        draftSavedAt: null,
        hasBodyDiff: false,
      },
    };
  }

  return {
    draftId: createDraftId(),
    threadType: "question",
    title: "",
    category: "",
    subcategory: "",
    subsubcategory: "",
    isPrivate: privateThreadsOnly,
    isAnonymous: false,
    isPinned: false,
    isMegathread: false,
    anonymousComments: false,
    session: {
      initialBody: "",
      restoredFromDraft: false,
      draftSavedAt: null,
      hasBodyDiff: false,
    },
  };
}

export function buildThreadDraftSnapshot(params: {
  mode: "create" | "edit";
  courseId: number;
  draftKey: string;
  existingThread: ThreadDetail | null;
  values: ThreadFormValues;
  privateThreadsOnly: boolean;
  body: string;
  now: number;
}): NewThreadDraft | EditThreadDraft {
  const {
    mode,
    courseId,
    draftKey,
    existingThread,
    values,
    privateThreadsOnly,
    body,
    now,
  } = params;

  if (mode === "edit" && existingThread) {
    return {
      key: draftKey,
      kind: "edit-thread",
      courseId,
      threadId: existingThread.id,
      threadNumber: existingThread.number,
      threadType: normalizeThreadType(existingThread.type),
      title: values.title,
      category: values.category,
      subcategory: values.subcategory,
      subsubcategory: values.subsubcategory,
      body,
      editorMode: "markdown",
      isPrivate: Boolean(existingThread.is_private),
      isAnonymous: existingThread.is_anonymous,
      isPinned: values.isPinned,
      isMegathread: values.isMegathread,
      anonymousComments: values.anonymousComments,
      updatedAt: now,
    };
  }

  return {
    key: draftKey,
    kind: "new-thread",
    draftId: values.draftId,
    courseId,
    threadType: values.threadType,
    title: values.title,
    category: values.category,
    subcategory: values.subcategory,
    subsubcategory: values.subsubcategory,
    body,
    editorMode: "markdown",
    isPrivate: privateThreadsOnly ? true : values.isPrivate,
    isAnonymous: values.isAnonymous,
    isPinned: values.isPinned,
    isMegathread: values.isMegathread,
    anonymousComments: values.anonymousComments,
    updatedAt: now,
  };
}

export function buildThreadSubmitPayload(params: {
  mode: "create" | "edit";
  existingThread: ThreadDetail | null;
  values: ThreadFormValues;
  xmlContent: string;
  staff: boolean;
  privateThreadsOnly: boolean;
}): PostThreadParams {
  const {
    mode,
    existingThread,
    values,
    xmlContent,
    staff,
    privateThreadsOnly,
  } = params;

  if (mode === "edit" && existingThread) {
    return {
      type: normalizeThreadType(existingThread.type),
      title: values.title.trim(),
      category: values.category,
      subcategory: values.subcategory,
      subsubcategory: values.subsubcategory,
      content: xmlContent,
      is_pinned: staff ? values.isPinned : existingThread.is_pinned,
      is_private: Boolean(existingThread.is_private),
      is_anonymous: existingThread.is_anonymous,
      is_megathread: staff
        ? values.isMegathread
        : Boolean(existingThread.is_megathread),
      anonymous_comments: staff
        ? values.anonymousComments
        : Boolean(existingThread.anonymous_comments),
    };
  }

  return {
    type: values.threadType,
    title: values.title.trim(),
    category: values.category,
    subcategory: values.subcategory,
    subsubcategory: values.subsubcategory,
    content: xmlContent,
    is_pinned: values.isPinned,
    is_private: privateThreadsOnly ? true : values.isPrivate,
    is_anonymous: values.isAnonymous,
    is_megathread: values.isMegathread,
    anonymous_comments: values.anonymousComments,
  };
}

export function buildThreadConfirmDialog(params: {
  mode: "create" | "edit";
  title: string;
  threadType: ThreadPostType;
  isPrivate: boolean;
  isAnonymous: boolean;
  privateThreadsOnly: boolean;
}): Omit<ConfirmDialogConfig, "onConfirm"> {
  const {
    mode,
    title,
    threadType,
    isPrivate,
    isAnonymous,
    privateThreadsOnly,
  } = params;

  if (mode === "edit") {
    return {
      title: "Update thread?",
      message: `Update "${title.trim()}" with your changes?`,
      variant: "default",
      confirmLabel: "Update",
      cancelLabel: "Cancel",
    };
  }

  const effectivePrivate = privateThreadsOnly || isPrivate;
  const visibilityParts: string[] = [];
  if (effectivePrivate) visibilityParts.push("private");
  if (isAnonymous) visibilityParts.push("anonymous");
  const visibilityNote =
    visibilityParts.length > 0 ? ` (${visibilityParts.join(", ")})` : "";
  const typeLabel = formatThreadTypeLabel(threadType).toLowerCase();

  return {
    title: `Post ${typeLabel}?`,
    message: `Post "${title.trim()}"${visibilityNote} to this course?`,
    variant: "default",
    confirmLabel: "Post",
    cancelLabel: "Cancel",
  };
}
