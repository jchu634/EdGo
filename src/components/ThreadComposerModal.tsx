import { Effect } from "effect";
import {
  FloppyDiskIcon,
  PaperPlaneTiltIcon,
  TrashIcon,
  WarningCircleIcon,
  XIcon,
} from "phosphor-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useMMKVBoolean } from "react-native-mmkv";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUniwind } from "uniwind";
import {
  ConfirmDialog,
  type ConfirmDialogConfig,
} from "@/src/components/Dialog";
import {
  buildVisibilityOptions,
  formatVisibilityShortLabel,
  getVisibilityChoice,
  InlineDropdownMenu,
  type InlineDropdownOption,
  InlineDropdownTrigger,
  parseVisibilityChoice,
  renderThreadTypeIcon,
  renderVisibilityIcon,
} from "@/src/components/InlineDropdown";
import RichContentEditor, {
  type ActiveFormats,
  type EditorViewMode,
  EMPTY_ACTIVE_FORMATS,
  type RichContentEditorHandle,
  RichContentToolbar,
} from "@/src/components/RichContentEditor";
import { useKeyboardHeight } from "@/src/hooks/useKeyboardHeight";
import {
  createDraftId,
  deleteDraft,
  type EditThreadDraft,
  getDraft,
  makeEditThreadDraftKey,
  makeNewThreadDraftKey,
  type NewThreadDraft,
  saveDraft,
  type ThreadPostType,
} from "@/src/lib/drafts";
import {
  edXmlToMarkdown,
  hasMeaningfulContent,
  markdownToEdXml,
} from "@/src/lib/edDocument";
import {
  createEditorHistory,
  type EditorHistoryState,
  pushEditorHistory,
  redoEditorHistory,
  undoEditorHistory,
} from "@/src/lib/editorHistory";
import {
  DEFAULT_NETWORK_RETRIES,
  editThread,
  type PostThreadParams,
  type PostThreadResponseThreadT,
  postThread,
  submitWithDraftFallback,
  syncCreatedThreadToDb,
  syncEditedThreadToDb,
} from "@/src/lib/mutations";
import { sendSubmissionFailedNotification } from "@/src/lib/notifications";
import { getNormalizedCourseCategories } from "@/src/lib/schema";
import {
  DEVELOPER_SETTINGS_KEY,
  EXPERIMENTAL_WYSIWYG_EDITOR_KEY,
  getCachedCourse,
  getCachedCourseRole,
  isStaffRole,
  settings,
} from "@/src/lib/storage";
import type { ThreadDetail } from "@/src/lib/thread-detail";
import { useCourseLayout } from "@/src/providers/courseLayoutProvider";
import { useDb } from "@/src/providers/dbProvider";
import { useDialog } from "@/src/providers/modalProvider";
import { useNetwork } from "@/src/providers/networkProvider";

type ThreadComposerProps =
  | {
      visible: boolean;
      mode: "create";
      courseId: number;
      initialCategory?: string;
      initialDraft?: NewThreadDraft | null;
      onClose: () => void;
      onSuccess: (thread: PostThreadResponseThreadT) => void;
    }
  | {
      visible: boolean;
      mode: "edit";
      courseId: number;
      existingThread: ThreadDetail;
      onClose: () => void;
      onSuccess: (thread: PostThreadResponseThreadT) => void;
    };

function normalizeThreadType(raw: string): ThreadPostType {
  if (raw === "question" || raw === "post" || raw === "announcement") {
    return raw;
  }
  return "post";
}

function formatThreadTypeLabel(type: ThreadPostType): string {
  if (type === "question") return "Question";
  if (type === "announcement") return "Announcement";
  return "Post";
}

export default function ThreadComposerModal(props: ThreadComposerProps) {
  const { visible, mode, courseId, onClose, onSuccess } = props;
  const insets = useSafeAreaInsets();
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const db = useDb();
  const { showDialog } = useDialog();
  const { isOnline } = useNetwork();
  const { isWide } = useCourseLayout();
  const isWideRef = useRef(isWide);
  isWideRef.current = isWide;
  const keyboardHeight = useKeyboardHeight();

  const course = useMemo(() => getCachedCourse(courseId), [courseId]);
  const courseRole = useMemo(() => getCachedCourseRole(courseId), [courseId]);
  const staff = isStaffRole(courseRole);
  const categories = useMemo(
    () => getNormalizedCourseCategories(course),
    [course],
  );
  const discussionSettings = course?.settings.discussion;
  const privateThreadsOnly = Boolean(discussionSettings?.private_threads_only);
  const allowPrivate =
    discussionSettings?.private !== false || privateThreadsOnly;
  const allowAnonymous = discussionSettings?.anonymous !== false;

  const existingThread = mode === "edit" ? props.existingThread : null;
  const initialCreateDraft =
    mode === "create" ? (props.initialDraft ?? null) : null;
  const initialCategoryProp =
    mode === "create" ? props.initialCategory : undefined;

  const draftIdRef = useRef<string>(
    initialCreateDraft?.draftId ?? createDraftId(),
  );
  const draftKey =
    mode === "edit" && existingThread
      ? makeEditThreadDraftKey(courseId, existingThread.id)
      : makeNewThreadDraftKey(courseId, draftIdRef.current);

  const originalMarkdown = useMemo(
    () => (existingThread ? edXmlToMarkdown(existingThread.content) : ""),
    [existingThread],
  );

  const [developerSettings] = useMMKVBoolean(
    DEVELOPER_SETTINGS_KEY,
    settings ?? undefined,
  );
  const [experimentalWysiwygFlag] = useMMKVBoolean(
    EXPERIMENTAL_WYSIWYG_EDITOR_KEY,
    settings ?? undefined,
  );
  const experimentalWysiwyg = Boolean(
    developerSettings && experimentalWysiwygFlag,
  );

  // State fields
  const [threadType, setThreadType] = useState<ThreadPostType>("question");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [subcategory, setSubcategory] = useState("");
  const [subsubcategory, setSubsubcategory] = useState("");
  const [bodyHistory, setBodyHistory] = useState<EditorHistoryState>(() =>
    createEditorHistory(""),
  );
  const body = bodyHistory.present;
  const canUndo = bodyHistory.past.length > 0;
  const canRedo = bodyHistory.future.length > 0;
  const [activeFormats, setActiveFormats] =
    useState<ActiveFormats>(EMPTY_ACTIVE_FORMATS);
  const [editorViewMode, setEditorViewMode] = useState<EditorViewMode>(() =>
    experimentalWysiwyg ? "preview" : isWide ? "both" : "raw",
  );
  const [isPrivate, setIsPrivate] = useState(privateThreadsOnly);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [isMegathread, setIsMegathread] = useState(false);
  const [anonymousComments, setAnonymousComments] = useState(false);

  const [restoredFromDraft, setRestoredFromDraft] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [retryAttempt, setRetryAttempt] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [openDropdown, setOpenDropdown] = useState<
    "type" | "visibility" | null
  >(null);
  const [confirmDialog, setConfirmDialog] =
    useState<ConfirmDialogConfig | null>(null);
  const submittedRef = useRef(false);
  const initializedRef = useRef(false);
  const mountedRef = useRef(true);
  const editorRef = useRef<RichContentEditorHandle>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Initialize form whenever modal opens
  useEffect(() => {
    if (!visible) {
      initializedRef.current = false;
      return;
    }

    submittedRef.current = false;
    setErrorMessage(null);
    setOpenDropdown(null);
    setConfirmDialog(null);
    setActiveFormats(EMPTY_ACTIVE_FORMATS);
    setEditorViewMode(
      experimentalWysiwyg ? "preview" : isWideRef.current ? "both" : "raw",
    );

    if (mode === "create") {
      const nextDraftId = initialCreateDraft?.draftId ?? createDraftId();
      draftIdRef.current = nextDraftId;
      if (initialCreateDraft) {
        const initialBody =
          initialCreateDraft.editorMode === "xml"
            ? edXmlToMarkdown(initialCreateDraft.body)
            : initialCreateDraft.body;
        setThreadType(initialCreateDraft.threadType);
        setTitle(initialCreateDraft.title);
        setCategory(initialCreateDraft.category);
        setSubcategory(initialCreateDraft.subcategory);
        setSubsubcategory(initialCreateDraft.subsubcategory);
        setBodyHistory(createEditorHistory(initialBody));
        setIsPrivate(privateThreadsOnly ? true : initialCreateDraft.isPrivate);
        setIsAnonymous(initialCreateDraft.isAnonymous);
        setIsPinned(initialCreateDraft.isPinned);
        setIsMegathread(initialCreateDraft.isMegathread);
        setAnonymousComments(initialCreateDraft.anonymousComments);
        setRestoredFromDraft(true);
        setDraftSavedAt(initialCreateDraft.updatedAt);
      } else {
        const defaultCat =
          initialCategoryProp ??
          (!discussionSettings?.category_unselected && categories.length > 0
            ? categories[0].name
            : "");
        setThreadType("question");
        setTitle("");
        setCategory(defaultCat);
        setSubcategory("");
        setSubsubcategory("");
        setBodyHistory(createEditorHistory(""));
        setIsPrivate(privateThreadsOnly);
        setIsAnonymous(false);
        setIsPinned(false);
        setIsMegathread(false);
        setAnonymousComments(false);
        setRestoredFromDraft(false);
        setDraftSavedAt(null);
      }
    } else if (existingThread) {
      // Type and visibility cannot be changed once a thread has been sent
      const lockedType = normalizeThreadType(existingThread.type);
      const lockedPrivate = Boolean(existingThread.is_private);
      const lockedAnonymous = existingThread.is_anonymous;

      const existingDraft = getDraft(
        makeEditThreadDraftKey(courseId, existingThread.id),
      );
      if (existingDraft && existingDraft.kind === "edit-thread") {
        const initialBody =
          existingDraft.editorMode === "xml"
            ? edXmlToMarkdown(existingDraft.body)
            : existingDraft.body;
        setThreadType(lockedType);
        setTitle(existingDraft.title);
        setCategory(existingDraft.category);
        setSubcategory(existingDraft.subcategory);
        setSubsubcategory(existingDraft.subsubcategory);
        setBodyHistory(createEditorHistory(initialBody));
        setIsPrivate(lockedPrivate);
        setIsAnonymous(lockedAnonymous);
        setIsPinned(staff ? existingDraft.isPinned : existingThread.is_pinned);
        setIsMegathread(
          staff
            ? existingDraft.isMegathread
            : Boolean(existingThread.is_megathread),
        );
        setAnonymousComments(
          staff
            ? existingDraft.anonymousComments
            : Boolean(existingThread.anonymous_comments),
        );
        setRestoredFromDraft(true);
        setDraftSavedAt(existingDraft.updatedAt);
      } else {
        setThreadType(lockedType);
        setTitle(existingThread.title);
        setCategory(existingThread.category);
        setSubcategory(existingThread.subcategory);
        setSubsubcategory(existingThread.subsubcategory);
        setBodyHistory(createEditorHistory(originalMarkdown));
        setIsPrivate(lockedPrivate);
        setIsAnonymous(lockedAnonymous);
        setIsPinned(existingThread.is_pinned);
        setIsMegathread(Boolean(existingThread.is_megathread));
        setAnonymousComments(Boolean(existingThread.anonymous_comments));
        setRestoredFromDraft(false);
        setDraftSavedAt(null);
      }
    }

    initializedRef.current = true;
  }, [
    visible,
    mode,
    courseId,
    existingThread,
    initialCreateDraft,
    initialCategoryProp,
    originalMarkdown,
    privateThreadsOnly,
    discussionSettings?.category_unselected,
    categories,
    staff,
    experimentalWysiwyg,
  ]);

  const hasEditDiff = useMemo(() => {
    if (mode !== "edit" || !existingThread) return false;
    return (
      title !== existingThread.title ||
      category !== existingThread.category ||
      subcategory !== existingThread.subcategory ||
      subsubcategory !== existingThread.subsubcategory ||
      body !== originalMarkdown ||
      (staff &&
        (isPinned !== existingThread.is_pinned ||
          isMegathread !== Boolean(existingThread.is_megathread) ||
          anonymousComments !== Boolean(existingThread.anonymous_comments)))
    );
  }, [
    mode,
    existingThread,
    title,
    category,
    subcategory,
    subsubcategory,
    body,
    originalMarkdown,
    staff,
    isPinned,
    isMegathread,
    anonymousComments,
  ]);

  const hasCreateContent =
    title.trim().length > 0 || hasMeaningfulContent(body, "markdown");

  // Debounced auto-save draft
  useEffect(() => {
    if (!visible || !initializedRef.current || submittedRef.current) return;

    const timer = setTimeout(() => {
      if (submittedRef.current) return;
      const now = Date.now();
      if (mode === "create") {
        if (!hasCreateContent) {
          deleteDraft(draftKey);
          setDraftSavedAt(null);
          return;
        }
        const draft: NewThreadDraft = {
          key: draftKey,
          kind: "new-thread",
          draftId: draftIdRef.current,
          courseId,
          threadType,
          title,
          category,
          subcategory,
          subsubcategory,
          body,
          editorMode: "markdown",
          isPrivate,
          isAnonymous,
          isPinned,
          isMegathread,
          anonymousComments,
          updatedAt: now,
        };
        saveDraft(draft);
        setDraftSavedAt(now);
      } else if (existingThread) {
        if (!hasEditDiff) {
          deleteDraft(draftKey);
          setDraftSavedAt(null);
          return;
        }
        const draft: EditThreadDraft = {
          key: draftKey,
          kind: "edit-thread",
          courseId,
          threadId: existingThread.id,
          threadNumber: existingThread.number,
          threadType: normalizeThreadType(existingThread.type),
          title,
          category,
          subcategory,
          subsubcategory,
          body,
          editorMode: "markdown",
          isPrivate: Boolean(existingThread.is_private),
          isAnonymous: existingThread.is_anonymous,
          isPinned,
          isMegathread,
          anonymousComments,
          updatedAt: now,
        };
        saveDraft(draft);
        setDraftSavedAt(now);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [
    visible,
    mode,
    courseId,
    draftKey,
    existingThread,
    hasCreateContent,
    hasEditDiff,
    threadType,
    title,
    category,
    subcategory,
    subsubcategory,
    body,
    isPrivate,
    isAnonymous,
    isPinned,
    isMegathread,
    anonymousComments,
  ]);

  const flushDraftAndClose = () => {
    if (!submittedRef.current) {
      const now = Date.now();
      if (mode === "create" && hasCreateContent) {
        saveDraft({
          key: draftKey,
          kind: "new-thread",
          draftId: draftIdRef.current,
          courseId,
          threadType,
          title,
          category,
          subcategory,
          subsubcategory,
          body,
          editorMode: "markdown",
          isPrivate,
          isAnonymous,
          isPinned,
          isMegathread,
          anonymousComments,
          updatedAt: now,
        });
      } else if (mode === "edit" && existingThread && hasEditDiff) {
        saveDraft({
          key: draftKey,
          kind: "edit-thread",
          courseId,
          threadId: existingThread.id,
          threadNumber: existingThread.number,
          threadType: normalizeThreadType(existingThread.type),
          title,
          category,
          subcategory,
          subsubcategory,
          body,
          editorMode: "markdown",
          isPrivate: Boolean(existingThread.is_private),
          isAnonymous: existingThread.is_anonymous,
          isPinned,
          isMegathread,
          anonymousComments,
          updatedAt: now,
        });
      }
    }
    onClose();
  };

  const handleDiscardDraft = () => {
    const hasChanges = mode === "create" ? hasCreateContent : hasEditDiff;
    if (!hasChanges && !restoredFromDraft) {
      deleteDraft(draftKey);
      onClose();
      return;
    }
    setConfirmDialog({
      title: "Discard draft?",
      message: "Your unsaved changes will be permanently deleted.",
      variant: "destructive",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
      onConfirm: () => {
        submittedRef.current = true;
        deleteDraft(draftKey);
        onClose();
      },
    });
  };

  const handleBodyChange = (
    next: string,
    options?: { forceCheckpoint?: boolean },
  ) => {
    setBodyHistory((prev) => pushEditorHistory(prev, next, options));
    if (errorMessage) setErrorMessage(null);
  };

  const handleUndo = () => {
    setBodyHistory((prev) => undoEditorHistory(prev));
  };

  const handleRedo = () => {
    setBodyHistory((prev) => redoEditorHistory(prev));
  };

  const selectedCategoryObj = useMemo(
    () => categories.find((c) => c.name === category) ?? null,
    [categories, category],
  );
  const subcategories = selectedCategoryObj?.subcategories ?? [];
  const selectedSubcategoryObj = useMemo(
    () => subcategories.find((c) => c.name === subcategory) ?? null,
    [subcategories, subcategory],
  );
  const subsubcategories = selectedSubcategoryObj?.subcategories ?? [];

  const availableTypes: InlineDropdownOption<ThreadPostType>[] = [
    {
      value: "question",
      label: "Question",
      description: "Ask a question that can receive answers.",
      icon: (color) => renderThreadTypeIcon("question", color, 16),
    },
    {
      value: "post",
      label: "Post",
      description: "Share a note or discussion topic.",
      icon: (color) => renderThreadTypeIcon("post", color, 16),
    },
    ...(staff
      ? [
          {
            value: "announcement" as const,
            label: "Announcement",
            description: "Course-wide staff announcement.",
            icon: (color: string) =>
              renderThreadTypeIcon("announcement", color, 16),
          },
        ]
      : []),
  ];

  const visibilityOptions = useMemo(
    () =>
      buildVisibilityOptions({
        allowPrivate: allowPrivate || isPrivate,
        allowAnonymous: allowAnonymous || isAnonymous,
        privateOnly: privateThreadsOnly,
      }),
    [allowPrivate, isPrivate, allowAnonymous, isAnonymous, privateThreadsOnly],
  );
  const effectivePrivate = privateThreadsOnly || isPrivate;
  const currentVisibility = getVisibilityChoice(effectivePrivate, isAnonymous);

  const executeSubmit = async () => {
    if (submitting) return;
    const xmlContent = markdownToEdXml(body);

    const payload: PostThreadParams =
      mode === "edit" && existingThread
        ? {
            type: normalizeThreadType(existingThread.type),
            title: title.trim(),
            category,
            subcategory,
            subsubcategory,
            content: xmlContent,
            is_pinned: staff ? isPinned : existingThread.is_pinned,
            is_private: Boolean(existingThread.is_private),
            is_anonymous: existingThread.is_anonymous,
            is_megathread: staff
              ? isMegathread
              : Boolean(existingThread.is_megathread),
            anonymous_comments: staff
              ? anonymousComments
              : Boolean(existingThread.anonymous_comments),
          }
        : {
            type: threadType,
            title: title.trim(),
            category,
            subcategory,
            subsubcategory,
            content: xmlContent,
            is_pinned: isPinned,
            is_private: privateThreadsOnly ? true : isPrivate,
            is_anonymous: isAnonymous,
            is_megathread: isMegathread,
            anonymous_comments: anonymousComments,
          };

    const draftSnapshot: NewThreadDraft | EditThreadDraft =
      mode === "edit" && existingThread
        ? {
            key: draftKey,
            kind: "edit-thread",
            courseId,
            threadId: existingThread.id,
            threadNumber: existingThread.number,
            threadType: normalizeThreadType(existingThread.type),
            title,
            category,
            subcategory,
            subsubcategory,
            body,
            editorMode: "markdown",
            isPrivate: Boolean(existingThread.is_private),
            isAnonymous: existingThread.is_anonymous,
            isPinned,
            isMegathread,
            anonymousComments,
            updatedAt: Date.now(),
          }
        : {
            key: draftKey,
            kind: "new-thread",
            draftId: draftIdRef.current,
            courseId,
            threadType,
            title,
            category,
            subcategory,
            subsubcategory,
            body,
            editorMode: "markdown",
            isPrivate: privateThreadsOnly ? true : isPrivate,
            isAnonymous,
            isPinned,
            isMegathread,
            anonymousComments,
            updatedAt: Date.now(),
          };

    const actionLabel = mode === "edit" ? "thread edit" : "new thread";

    setSubmitting(true);
    setRetryAttempt(null);
    setErrorMessage(null);

    try {
      const outcome = await submitWithDraftFallback(
        async () => {
          if (mode === "create") {
            return await Effect.runPromise(postThread(courseId, payload));
          }
          if (!existingThread) {
            throw new Error("Missing thread to edit.");
          }
          return await Effect.runPromise(
            editThread(existingThread.id, payload),
          );
        },
        {
          draft: draftSnapshot,
          maxRetries: DEFAULT_NETWORK_RETRIES,
          onRetry: (attempt) => {
            if (mountedRef.current) {
              setRetryAttempt(attempt);
            }
          },
          onNetworkFailure: async () => {
            const notified = await sendSubmissionFailedNotification({
              actionLabel,
              courseId,
              threadNumber: existingThread?.number,
              draftKey,
            });
            if (!notified) {
              const failureTitle = `Failed to send ${actionLabel}`;
              const failureMessage =
                "Network failed after 3 retries. Your message has been returned to drafts.";
              if (mountedRef.current) {
                await new Promise<void>((resolve) => {
                  setConfirmDialog({
                    title: failureTitle,
                    message: failureMessage,
                    variant: "destructive",
                    confirmLabel: "OK",
                    cancelLabel: null,
                    onConfirm: resolve,
                    onCancel: resolve,
                  });
                });
              } else {
                showDialog({
                  title: failureTitle,
                  message: failureMessage,
                  variant: "destructive",
                  confirmLabel: "OK",
                  cancelLabel: null,
                });
              }
            }
          },
        },
      );

      if (outcome.status === "succeeded") {
        if (mode === "create") {
          await syncCreatedThreadToDb(
            db,
            courseId,
            outcome.result.thread,
          ).catch((err) => {
            console.warn("[ThreadComposer] local DB sync failed:", err);
          });
        } else {
          await syncEditedThreadToDb(db, outcome.result.thread).catch((err) => {
            console.warn("[ThreadComposer] local DB update failed:", err);
          });
        }
        submittedRef.current = true;
        onSuccess(outcome.result.thread);
      } else if (outcome.status === "returned_to_drafts") {
        submittedRef.current = true;
        if (mountedRef.current) {
          onClose();
        }
      } else if (mountedRef.current) {
        const msg =
          outcome.error instanceof Error
            ? outcome.error.message
            : "Something went wrong. Try again.";
        setErrorMessage(msg);
      }
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
        setRetryAttempt(null);
      }
    }
  };

  const handleSubmit = () => {
    setErrorMessage(null);

    if (!title.trim()) {
      setErrorMessage("Please enter a title.");
      return;
    }
    if (!hasMeaningfulContent(body, "markdown")) {
      setErrorMessage("Please enter a message body.");
      return;
    }
    if (!isOnline) {
      setErrorMessage(
        "You're offline. Your draft has been saved locally and can be submitted once you reconnect.",
      );
      return;
    }

    if (mode === "edit") {
      setConfirmDialog({
        title: "Update thread?",
        message: `Update "${title.trim()}" with your changes?`,
        variant: "default",
        confirmLabel: "Update",
        cancelLabel: "Cancel",
        onConfirm: () => {
          void executeSubmit();
        },
      });
      return;
    }

    const effectivePrivate = privateThreadsOnly || isPrivate;
    const visibilityParts: string[] = [];
    if (effectivePrivate) visibilityParts.push("private");
    if (isAnonymous) visibilityParts.push("anonymous");
    const visibilityNote =
      visibilityParts.length > 0 ? ` (${visibilityParts.join(", ")})` : "";
    const typeLabel = formatThreadTypeLabel(threadType).toLowerCase();

    setConfirmDialog({
      title: `Post ${typeLabel}?`,
      message: `Post "${title.trim()}"${visibilityNote} to this course?`,
      variant: "default",
      confirmLabel: "Post",
      cancelLabel: "Cancel",
      onConfirm: () => {
        void executeSubmit();
      },
    });
  };

  const handleDialogConfirm = () => {
    const current = confirmDialog;
    setConfirmDialog(null);
    current?.onConfirm?.();
  };

  const handleDialogCancel = () => {
    const current = confirmDialog;
    setConfirmDialog(null);
    if (current?.onCancel) {
      current.onCancel();
    } else if (current?.cancelLabel === null) {
      current.onConfirm?.();
    }
  };

  const iconColor = isDark ? "#f1f5f9" : "#111827";

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={
        Platform.OS === "ios" && !isWide ? "pageSheet" : "fullScreen"
      }
      onRequestClose={flushDraftAndClose}
    >
      <KeyboardAvoidingView
        className="flex-1 bg-white dark:bg-black"
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{
          paddingTop: Platform.OS === "android" || isWide ? insets.top : 0,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        }}
      >
        {/* Top bar */}
        <View className="flex-row items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-neutral-800">
          <View className="flex-row items-center gap-x-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close composer"
              hitSlop={8}
              onPress={flushDraftAndClose}
              className="rounded-lg p-1.5 active:bg-gray-100 dark:active:bg-neutral-800"
            >
              <XIcon size={22} color={iconColor} />
            </Pressable>
            <View>
              <Text className="font-display-bold text-lg text-gray-900 dark:text-slate-100">
                {mode === "edit" ? "Edit Thread" : "New Thread"}
              </Text>
              {draftSavedAt !== null && (
                <View className="flex-row items-center gap-x-1">
                  <FloppyDiskIcon size={11} color="#16a34a" />
                  <Text className="font-display text-[11px] text-green-600 dark:text-green-400">
                    Draft saved
                  </Text>
                </View>
              )}
            </View>
          </View>

          <View className="flex-row items-center gap-x-2">
            {(hasCreateContent || hasEditDiff || restoredFromDraft) && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Discard draft"
                onPress={handleDiscardDraft}
                disabled={submitting}
                className="rounded-lg p-2 active:bg-red-100 dark:active:bg-red-950"
              >
                <TrashIcon size={19} color="#ef4444" />
              </Pressable>
            )}
            {mode === "edit" ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send edited thread"
                onPress={handleSubmit}
                disabled={submitting || !isOnline}
                className={`size-10 items-center justify-center rounded-xl ${
                  submitting || !isOnline
                    ? "bg-purple-400"
                    : "bg-[#70069e] active:bg-purple-900"
                }`}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <PaperPlaneTiltIcon size={18} color="white" weight="fill" />
                )}
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Post thread"
                onPress={handleSubmit}
                disabled={submitting || !isOnline}
                className={`flex-row items-center gap-x-1.5 rounded-xl px-3.5 py-2 ${
                  submitting || !isOnline
                    ? "bg-purple-400"
                    : "bg-[#70069e] active:bg-purple-900"
                }`}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <PaperPlaneTiltIcon size={16} color="white" weight="fill" />
                )}
                <Text className="font-display-semibold text-sm text-white">
                  {submitting ? "Posting..." : "Post"}
                </Text>
              </Pressable>
            )}
          </View>
        </View>

        <ScrollView
          className="flex-1"
          stickyHeaderIndices={[1]}
          contentContainerStyle={{
            paddingBottom: Math.max(160, keyboardHeight + 140),
          }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Child 0: Fields above Content */}
          <View className="gap-y-4 px-4 pt-4 pb-2">
            {/* Read-only metadata summary in edit mode */}
            {mode === "edit" && existingThread && (
              <View className="flex-row flex-wrap items-center gap-2">
                <View className="flex-row items-center gap-x-1 rounded-full bg-gray-100 px-2.5 py-0.5 dark:bg-neutral-800">
                  {renderThreadTypeIcon(
                    normalizeThreadType(existingThread.type),
                    isDark ? "#cbd5e1" : "#374151",
                    12,
                  )}
                  <Text className="font-display-semibold text-xs text-gray-700 dark:text-slate-300">
                    {formatThreadTypeLabel(
                      normalizeThreadType(existingThread.type),
                    )}
                  </Text>
                </View>
                {existingThread.is_private ? (
                  <View className="flex-row items-center gap-x-1 rounded-full bg-amber-100 px-2.5 py-0.5 dark:bg-amber-950">
                    {renderVisibilityIcon("private", "#b45309", 11)}
                    <Text className="font-display-semibold text-xs text-amber-800 dark:text-amber-300">
                      Private
                    </Text>
                  </View>
                ) : existingThread.is_anonymous ? (
                  <View className="flex-row items-center gap-x-1 rounded-full bg-purple-100 px-2.5 py-0.5 dark:bg-purple-950">
                    {renderVisibilityIcon(
                      "anonymous",
                      isDark ? "#e9d5ff" : "#6b21a8",
                      11,
                    )}
                    <Text className="font-display-semibold text-xs text-purple-800 dark:text-purple-200">
                      Anonymous
                    </Text>
                  </View>
                ) : (
                  <View className="flex-row items-center gap-x-1 rounded-full bg-gray-100 px-2.5 py-0.5 dark:bg-neutral-800">
                    {renderVisibilityIcon(
                      "public",
                      isDark ? "#cbd5e1" : "#374151",
                      11,
                    )}
                    <Text className="font-display-semibold text-xs text-gray-700 dark:text-slate-300">
                      Public
                    </Text>
                  </View>
                )}
              </View>
            )}

            {/* Retrying banner */}
            {retryAttempt !== null && (
              <View className="flex-row items-center gap-x-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 dark:border-amber-800 dark:bg-amber-950/40">
                <ActivityIndicator size="small" color="#d97706" />
                <Text className="font-display flex-1 text-xs text-amber-900 dark:text-amber-200">
                  Network error — retrying ({retryAttempt}/
                  {DEFAULT_NETWORK_RETRIES})...
                </Text>
              </View>
            )}

            {/* Offline warning */}
            {!isOnline && (
              <View className="flex-row items-center gap-x-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 dark:border-amber-800 dark:bg-amber-950/40">
                <WarningCircleIcon size={18} color="#d97706" weight="fill" />
                <Text className="font-display flex-1 text-xs text-amber-900 dark:text-amber-200">
                  Offline — your draft is saved automatically. Reconnect to{" "}
                  {mode === "edit" ? "send changes" : "post"}.
                </Text>
              </View>
            )}

            {/* Error banner */}
            {errorMessage && (
              <View className="flex-row items-center gap-x-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2.5 dark:border-red-900 dark:bg-red-950/40">
                <WarningCircleIcon size={18} color="#dc2626" weight="fill" />
                <Text className="font-display flex-1 text-xs text-red-800 dark:text-red-200">
                  {errorMessage}
                </Text>
              </View>
            )}

            {/* Title */}
            <View className="gap-y-1.5">
              <Text className="font-display-semibold text-xs tracking-wide text-gray-500 uppercase dark:text-neutral-400">
                Title
              </Text>
              <TextInput
                value={title}
                onChangeText={(next) => {
                  setTitle(next);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="Give your thread a clear title..."
                placeholderTextColor={isDark ? "#737373" : "#9ca3af"}
                editable={!submitting}
                returnKeyType="next"
                className="font-display-semibold rounded-xl border border-gray-300 bg-white px-3.5 py-3 text-base text-gray-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-slate-100"
              />
            </View>

            {/* Type & Visibility compact inline dropdowns (create mode only) */}
            {mode === "create" && (
              <View className="gap-y-2">
                <View className="flex-row items-center gap-x-2">
                  <InlineDropdownTrigger
                    label="Type"
                    valueLabel={formatThreadTypeLabel(threadType)}
                    open={openDropdown === "type"}
                    disabled={submitting}
                    leadingIcon={renderThreadTypeIcon(
                      threadType,
                      isDark ? "#c084fc" : "#70069e",
                      13,
                    )}
                    onPress={() =>
                      setOpenDropdown((prev) =>
                        prev === "type" ? null : "type",
                      )
                    }
                  />
                  {visibilityOptions.length > 0 && (
                    <InlineDropdownTrigger
                      label="Visibility"
                      valueLabel={formatVisibilityShortLabel(currentVisibility)}
                      open={openDropdown === "visibility"}
                      disabled={submitting || visibilityOptions.length <= 1}
                      leadingIcon={renderVisibilityIcon(
                        currentVisibility,
                        currentVisibility === "private"
                          ? "#b45309"
                          : isDark
                            ? "#c084fc"
                            : "#70069e",
                        13,
                      )}
                      onPress={() =>
                        setOpenDropdown((prev) =>
                          prev === "visibility" ? null : "visibility",
                        )
                      }
                    />
                  )}
                </View>

                {openDropdown === "type" && (
                  <InlineDropdownMenu
                    options={availableTypes}
                    selectedValue={threadType}
                    disabled={submitting}
                    onSelect={(nextType) => {
                      setThreadType(nextType);
                      setOpenDropdown(null);
                    }}
                  />
                )}

                {openDropdown === "visibility" && (
                  <InlineDropdownMenu
                    options={visibilityOptions}
                    selectedValue={currentVisibility}
                    disabled={submitting}
                    onSelect={(choice) => {
                      const next = parseVisibilityChoice(choice);
                      setIsPrivate(privateThreadsOnly ? true : next.isPrivate);
                      setIsAnonymous(next.isAnonymous);
                      setOpenDropdown(null);
                    }}
                  />
                )}
              </View>
            )}

            {/* Category / Subcategory / Subsubcategory */}
            {categories.length > 0 && (
              <View className="gap-y-2">
                <Text className="font-display-semibold text-xs tracking-wide text-gray-500 uppercase dark:text-neutral-400">
                  Category
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ gap: 8 }}
                >
                  {categories.map((cat) => {
                    const selected = category === cat.name;
                    return (
                      <Pressable
                        key={cat.name}
                        onPress={() => {
                          setCategory(cat.name);
                          setSubcategory("");
                          setSubsubcategory("");
                        }}
                        className={`rounded-xl border px-3 py-1.5 ${
                          selected
                            ? "border-[#70069e] bg-[#70069e]"
                            : "border-gray-300 bg-gray-100 dark:border-neutral-700 dark:bg-neutral-800"
                        }`}
                      >
                        <Text
                          className={`font-display-semibold text-xs ${
                            selected
                              ? "text-white"
                              : "text-gray-800 dark:text-slate-200"
                          }`}
                        >
                          {cat.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {subcategories.length > 0 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={{ gap: 8 }}
                  >
                    {subcategories.map((sub) => {
                      const selected = subcategory === sub.name;
                      return (
                        <Pressable
                          key={sub.name}
                          onPress={() => {
                            setSubcategory(selected ? "" : sub.name);
                            setSubsubcategory("");
                          }}
                          className={`rounded-lg border px-2.5 py-1 ${
                            selected
                              ? "border-purple-600 bg-purple-100 dark:bg-purple-950"
                              : "border-gray-200 bg-gray-50 dark:border-neutral-700 dark:bg-neutral-900"
                          }`}
                        >
                          <Text
                            className={`font-display text-xs ${
                              selected
                                ? "text-purple-900 dark:text-purple-200"
                                : "text-gray-700 dark:text-slate-300"
                            }`}
                          >
                            {sub.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                )}

                {subsubcategories.length > 0 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={{ gap: 8 }}
                  >
                    {subsubcategories.map((subsub) => {
                      const selected = subsubcategory === subsub.name;
                      return (
                        <Pressable
                          key={subsub.name}
                          onPress={() =>
                            setSubsubcategory(selected ? "" : subsub.name)
                          }
                          className={`rounded-lg border px-2.5 py-1 ${
                            selected
                              ? "border-purple-500 bg-purple-50 dark:bg-purple-950/60"
                              : "border-gray-200 bg-gray-50 dark:border-neutral-800 dark:bg-neutral-900"
                          }`}
                        >
                          <Text
                            className={`font-display text-xs ${
                              selected
                                ? "text-purple-800 dark:text-purple-200"
                                : "text-gray-600 dark:text-slate-400"
                            }`}
                          >
                            {subsub.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                )}

                {mode === "create" &&
                  selectedCategoryObj?.threadTemplate &&
                  !hasMeaningfulContent(body, "markdown") && (
                    <Pressable
                      onPress={() => {
                        const templateMd = edXmlToMarkdown(
                          selectedCategoryObj.threadTemplate ?? "",
                        );
                        setBodyHistory((prev) =>
                          pushEditorHistory(prev, templateMd, {
                            forceCheckpoint: true,
                          }),
                        );
                      }}
                      className="self-start rounded-lg bg-purple-100 px-2.5 py-1 dark:bg-purple-950"
                    >
                      <Text className="font-display-semibold text-xs text-purple-800 dark:text-purple-200">
                        Insert {selectedCategoryObj.name} template
                      </Text>
                    </Pressable>
                  )}
              </View>
            )}

            <Text className="font-display-semibold text-xs tracking-wide text-gray-500 uppercase dark:text-neutral-400">
              Content
            </Text>
          </View>

          {/* Child 1 (Sticky): Formatting toolbar sits directly above Content and sticks on scroll */}
          <View
            collapsable={false}
            className="bg-white dark:bg-black"
            style={{ zIndex: 10, elevation: 2 }}
          >
            <RichContentToolbar
              activeFormats={activeFormats}
              viewMode={editorViewMode}
              onChangeViewMode={setEditorViewMode}
              experimentalWysiwyg={experimentalWysiwyg}
              allowSplitView={isWide}
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onToolbarAction={(actionId) =>
                editorRef.current?.applyToolbarAction(actionId)
              }
              editable={!submitting}
            />
          </View>

          {/* Child 2: Body Editor & Options */}
          <View className="gap-y-4 px-4 pt-3">
            <RichContentEditor
              ref={editorRef}
              value={body}
              courseId={courseId}
              viewMode={editorViewMode}
              onChangeViewMode={setEditorViewMode}
              experimentalWysiwyg={experimentalWysiwyg}
              allowSplitView={isWide}
              hideToolbar
              onChangeValue={handleBodyChange}
              onActiveFormatsChange={setActiveFormats}
              editable={!submitting}
              minHeight={isWide ? 340 : 220}
            />

            {/* Staff moderation options */}
            {staff && (
              <View className="gap-y-3 rounded-xl border border-gray-200 bg-gray-50 p-3.5 dark:border-neutral-800 dark:bg-neutral-900">
                <Text className="font-display-semibold text-xs tracking-wide text-gray-500 uppercase dark:text-neutral-400">
                  Staff Options
                </Text>

                <View className="flex-row items-center justify-between">
                  <View className="flex-1 pr-3">
                    <Text className="font-display-semibold text-sm text-gray-900 dark:text-slate-100">
                      Pin thread
                    </Text>
                    <Text className="font-display text-xs text-gray-500 dark:text-neutral-400">
                      Keep this thread pinned at the top of the course feed.
                    </Text>
                  </View>
                  <Switch
                    value={isPinned}
                    disabled={submitting}
                    onValueChange={setIsPinned}
                    trackColor={{ false: "#767577", true: "#a855f7" }}
                    thumbColor={isPinned ? "#70069e" : "#f4f3f4"}
                  />
                </View>

                <View className="flex-row items-center justify-between">
                  <View className="flex-1 pr-3">
                    <Text className="font-display-semibold text-sm text-gray-900 dark:text-slate-100">
                      Megathread
                    </Text>
                  </View>
                  <Switch
                    value={isMegathread}
                    disabled={submitting}
                    onValueChange={setIsMegathread}
                    trackColor={{ false: "#767577", true: "#a855f7" }}
                    thumbColor={isMegathread ? "#70069e" : "#f4f3f4"}
                  />
                </View>

                <View className="flex-row items-center justify-between">
                  <View className="flex-1 pr-3">
                    <Text className="font-display-semibold text-sm text-gray-900 dark:text-slate-100">
                      Allow anonymous comments
                    </Text>
                  </View>
                  <Switch
                    value={anonymousComments}
                    disabled={submitting}
                    onValueChange={setAnonymousComments}
                    trackColor={{ false: "#767577", true: "#a855f7" }}
                    thumbColor={anonymousComments ? "#70069e" : "#f4f3f4"}
                  />
                </View>
              </View>
            )}
          </View>
        </ScrollView>

        <ConfirmDialog
          visible={confirmDialog !== null}
          title={confirmDialog?.title ?? ""}
          message={confirmDialog?.message}
          variant={confirmDialog?.variant}
          confirmLabel={confirmDialog?.confirmLabel}
          cancelLabel={confirmDialog?.cancelLabel}
          dismissOnBackdropPress={confirmDialog?.dismissOnBackdropPress}
          onConfirm={handleDialogConfirm}
          onCancel={handleDialogCancel}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
}
