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
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useMMKVBoolean } from "react-native-mmkv";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUniwind } from "uniwind";
import {
  buildVisibilityOptions,
  formatVisibilityShortLabel,
  getVisibilityChoice,
  InlineDropdownMenu,
  type InlineDropdownOption,
  InlineDropdownTrigger,
  parseVisibilityChoice,
  renderCommentTypeIcon,
  renderVisibilityIcon,
} from "@/src/components/InlineDropdown";
import RichContentEditor, {
  type EditorTab,
  type RichContentEditorHandle,
  RichContentToolbar,
  resolveEditorTabSwitch,
} from "@/src/components/RichContentEditor";
import type { CommentType } from "@/src/components/ThreadComments";
import { useKeyboardHeight } from "@/src/hooks/useKeyboardHeight";
import {
  type CommentPostType,
  deleteDraft,
  type EditCommentDraft,
  type EditorMode,
  getDraft,
  makeEditCommentDraftKey,
  makeNewCommentDraftKey,
  type NewCommentDraft,
  saveDraft,
} from "@/src/lib/drafts";
import {
  edXmlToMarkdown,
  edXmlToPlaintext,
  hasMeaningfulContent,
  isValidEdXml,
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
  type EdCommentT,
  editComment,
  normalizeMutationComment,
  postComment,
  submitWithDraftFallback,
} from "@/src/lib/mutations";
import { sendSubmissionFailedNotification } from "@/src/lib/notifications";
import {
  getCachedCourse,
  getCachedCourseRole,
  isStaffRole,
  settings,
} from "@/src/lib/storage";
import type { ThreadDetail } from "@/src/lib/thread-detail";
import { useNetwork } from "@/src/providers/networkProvider";

export type CommentComposerTarget =
  | {
      mode: "create";
      defaultType: CommentPostType;
      parentComment?: CommentType | null;
      parentAuthorName?: string | null;
    }
  | {
      mode: "edit";
      existingComment: CommentType;
    };

interface CommentComposerModalProps {
  visible: boolean;
  courseId: number;
  thread: ThreadDetail;
  target: CommentComposerTarget | null;
  onClose: () => void;
  onSuccess: (comment: EdCommentT, mode: "create" | "edit") => void;
}

export default function CommentComposerModal({
  visible,
  courseId,
  thread,
  target,
  onClose,
  onSuccess,
}: CommentComposerModalProps) {
  const insets = useSafeAreaInsets();
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const { isOnline } = useNetwork();
  const keyboardHeight = useKeyboardHeight();
  const [developerSettings = false] = useMMKVBoolean(
    "user.developer_settings",
    settings ?? undefined,
  );
  const [showXmlEditorSetting = false] = useMMKVBoolean(
    "debug.show_xml_editor",
    settings ?? undefined,
  );
  const showXmlEditor = developerSettings && showXmlEditorSetting;

  const course = useMemo(() => getCachedCourse(courseId), [courseId]);
  const courseRole = useMemo(() => getCachedCourseRole(courseId), [courseId]);
  const staff = isStaffRole(courseRole);
  const discussionSettings = course?.settings.discussion;

  const allowAnonymousComments =
    Boolean(thread.anonymous_comments) ||
    discussionSettings?.anonymous_comments !== false;

  const isEdit = target?.mode === "edit";
  const existingComment =
    target?.mode === "edit" ? target.existingComment : null;
  const parentComment =
    target?.mode === "create" ? (target.parentComment ?? null) : null;
  const parentAuthorName =
    target?.mode === "create" ? (target.parentAuthorName ?? null) : null;

  const draftKey = useMemo(() => {
    if (!target) return null;
    if (target.mode === "edit") {
      return makeEditCommentDraftKey(
        courseId,
        thread.id,
        target.existingComment.id,
      );
    }
    return makeNewCommentDraftKey(
      courseId,
      thread.id,
      target.parentComment?.id ?? null,
    );
  }, [target, courseId, thread.id]);

  const originalMarkdown = useMemo(
    () => (existingComment ? edXmlToMarkdown(existingComment.content) : ""),
    [existingComment],
  );

  const [commentType, setCommentType] = useState<CommentPostType>("comment");
  const [bodyHistory, setBodyHistory] = useState<EditorHistoryState>(() =>
    createEditorHistory(""),
  );
  const body = bodyHistory.present;
  const canUndo = bodyHistory.past.length > 0;
  const canRedo = bodyHistory.future.length > 0;
  const [editorMode, setEditorMode] = useState<EditorMode>("markdown");
  const [editorTab, setEditorTab] = useState<EditorTab>("write");
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [isPrivate, setIsPrivate] = useState(false);

  const [restoredFromDraft, setRestoredFromDraft] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [retryAttempt, setRetryAttempt] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [openDropdown, setOpenDropdown] = useState<
    "type" | "visibility" | null
  >(null);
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

  // Initialize state when modal opens for a target
  useEffect(() => {
    if (!visible || !target || !draftKey) {
      initializedRef.current = false;
      return;
    }

    submittedRef.current = false;
    setErrorMessage(null);
    setOpenDropdown(null);

    const saved = getDraft(draftKey);

    if (target.mode === "create") {
      if (saved && saved.kind === "new-comment") {
        const useXml = showXmlEditor && saved.editorMode === "xml";
        const initialBody =
          !useXml && saved.editorMode === "xml"
            ? edXmlToMarkdown(saved.body)
            : saved.body;
        setCommentType(target.parentComment ? "comment" : saved.commentType);
        setBodyHistory(createEditorHistory(initialBody));
        setEditorMode(useXml ? "xml" : "markdown");
        setEditorTab(useXml ? "xml" : "write");
        setIsAnonymous(saved.isAnonymous);
        setIsPrivate(saved.isPrivate);
        setRestoredFromDraft(true);
        setDraftSavedAt(saved.updatedAt);
      } else {
        setCommentType(target.parentComment ? "comment" : target.defaultType);
        setBodyHistory(createEditorHistory(""));
        setEditorMode("markdown");
        setEditorTab("write");
        setIsAnonymous(false);
        setIsPrivate(false);
        setRestoredFromDraft(false);
        setDraftSavedAt(null);
      }
    } else {
      // Type and visibility cannot be changed once a comment/answer has been sent
      const lockedType = target.existingComment.type;
      const lockedAnonymous = target.existingComment.is_anonymous;
      const lockedPrivate = target.existingComment.is_private;

      if (saved && saved.kind === "edit-comment") {
        const useXml = showXmlEditor && saved.editorMode === "xml";
        const initialBody =
          !useXml && saved.editorMode === "xml"
            ? edXmlToMarkdown(saved.body)
            : saved.body;
        setCommentType(lockedType);
        setBodyHistory(createEditorHistory(initialBody));
        setEditorMode(useXml ? "xml" : "markdown");
        setEditorTab(useXml ? "xml" : "write");
        setIsAnonymous(lockedAnonymous);
        setIsPrivate(lockedPrivate);
        setRestoredFromDraft(true);
        setDraftSavedAt(saved.updatedAt);
      } else {
        setCommentType(lockedType);
        setBodyHistory(createEditorHistory(originalMarkdown));
        setEditorMode("markdown");
        setEditorTab("write");
        setIsAnonymous(lockedAnonymous);
        setIsPrivate(lockedPrivate);
        setRestoredFromDraft(false);
        setDraftSavedAt(null);
      }
    }

    initializedRef.current = true;
  }, [visible, target, draftKey, originalMarkdown, showXmlEditor]);

  const hasEditDiff = useMemo(() => {
    if (!isEdit || !existingComment) return false;
    return body !== originalMarkdown || editorMode !== "markdown";
  }, [isEdit, existingComment, body, originalMarkdown, editorMode]);

  const hasCreateContent = body.trim().length > 0;

  // Debounced auto-save draft
  useEffect(() => {
    if (
      !visible ||
      !target ||
      !draftKey ||
      !initializedRef.current ||
      submittedRef.current
    ) {
      return;
    }

    const timer = setTimeout(() => {
      if (submittedRef.current) return;
      const now = Date.now();
      if (target.mode === "create") {
        if (!hasCreateContent) {
          deleteDraft(draftKey);
          setDraftSavedAt(null);
          return;
        }
        const draft: NewCommentDraft = {
          key: draftKey,
          kind: "new-comment",
          courseId,
          threadId: thread.id,
          threadNumber: thread.number,
          threadTitle: thread.title,
          parentCommentId: target.parentComment?.id ?? null,
          parentAuthorName: target.parentAuthorName ?? null,
          commentType: target.parentComment ? "comment" : commentType,
          body,
          editorMode,
          isAnonymous,
          isPrivate,
          updatedAt: now,
        };
        saveDraft(draft);
        setDraftSavedAt(now);
      } else {
        if (!hasEditDiff) {
          deleteDraft(draftKey);
          setDraftSavedAt(null);
          return;
        }
        const draft: EditCommentDraft = {
          key: draftKey,
          kind: "edit-comment",
          courseId,
          threadId: thread.id,
          threadNumber: thread.number,
          threadTitle: thread.title,
          commentId: target.existingComment.id,
          commentType: target.existingComment.type,
          body,
          editorMode,
          isAnonymous: target.existingComment.is_anonymous,
          isPrivate: target.existingComment.is_private,
          updatedAt: now,
        };
        saveDraft(draft);
        setDraftSavedAt(now);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [
    visible,
    target,
    draftKey,
    courseId,
    thread.id,
    thread.number,
    thread.title,
    hasCreateContent,
    hasEditDiff,
    commentType,
    body,
    editorMode,
    isAnonymous,
    isPrivate,
  ]);

  const flushDraftAndClose = () => {
    if (target && draftKey && !submittedRef.current) {
      const now = Date.now();
      if (target.mode === "create" && hasCreateContent) {
        saveDraft({
          key: draftKey,
          kind: "new-comment",
          courseId,
          threadId: thread.id,
          threadNumber: thread.number,
          threadTitle: thread.title,
          parentCommentId: target.parentComment?.id ?? null,
          parentAuthorName: target.parentAuthorName ?? null,
          commentType: target.parentComment ? "comment" : commentType,
          body,
          editorMode,
          isAnonymous,
          isPrivate,
          updatedAt: now,
        });
      } else if (target.mode === "edit" && hasEditDiff) {
        saveDraft({
          key: draftKey,
          kind: "edit-comment",
          courseId,
          threadId: thread.id,
          threadNumber: thread.number,
          threadTitle: thread.title,
          commentId: target.existingComment.id,
          commentType: target.existingComment.type,
          body,
          editorMode,
          isAnonymous: target.existingComment.is_anonymous,
          isPrivate: target.existingComment.is_private,
          updatedAt: now,
        });
      }
    }
    onClose();
  };

  const handleDiscardDraft = () => {
    if (!draftKey) {
      onClose();
      return;
    }
    const hasChanges = isEdit ? hasEditDiff : hasCreateContent;
    if (!hasChanges && !restoredFromDraft) {
      deleteDraft(draftKey);
      onClose();
      return;
    }
    Alert.alert(
      "Discard draft?",
      "Your unsaved changes will be permanently deleted.",
      [
        { text: "Keep editing", style: "cancel" },
        {
          text: "Discard",
          style: "destructive",
          onPress: () => {
            submittedRef.current = true;
            deleteDraft(draftKey);
            onClose();
          },
        },
      ],
    );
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

  const handleSelectEditorTab = (nextTab: EditorTab) => {
    if (nextTab === editorTab) return;
    if (nextTab === "xml" && !showXmlEditor) return;
    const resolved = resolveEditorTabSwitch(nextTab, editorMode, body);
    if (resolved) {
      setEditorMode(resolved.nextMode);
      setBodyHistory(createEditorHistory(resolved.nextValue));
    }
    setEditorTab(nextTab);
  };

  // Type can only be selected when creating a top-level entry on a question thread
  const canChooseAnswerType =
    thread.type === "question" && target?.mode === "create" && !parentComment;

  const commentTypeOptions: InlineDropdownOption<CommentPostType>[] = [
    {
      value: "answer",
      label: "Answer",
      description: "Directly answer the question.",
      icon: (color) => renderCommentTypeIcon("answer", color, 16),
    },
    {
      value: "comment",
      label: "Comment",
      description: "Add a follow-up note or discussion comment.",
      icon: (color) => renderCommentTypeIcon("comment", color, 16),
    },
  ];

  const visibilityOptions = useMemo(
    () =>
      buildVisibilityOptions({
        allowPrivate: staff || isPrivate,
        allowAnonymous: allowAnonymousComments || isAnonymous,
      }),
    [staff, isPrivate, allowAnonymousComments, isAnonymous],
  );
  const showVisibilityDropdown = !isEdit && visibilityOptions.length > 1;
  const currentVisibility = getVisibilityChoice(isPrivate, isAnonymous);

  const headingTitle = (() => {
    if (!target) return "";
    if (target.mode === "edit") {
      return commentType === "answer" ? "Edit Answer" : "Edit Comment";
    }
    if (target.parentComment) {
      return `Reply to ${target.parentAuthorName ?? "Comment"}`;
    }
    return commentType === "answer" ? "Answer" : "Comment";
  })();

  const parentPreviewText = useMemo(() => {
    if (!parentComment) return null;
    const plain =
      parentComment.document?.trim() || edXmlToPlaintext(parentComment.content);
    return plain.length > 180 ? `${plain.slice(0, 177)}...` : plain;
  }, [parentComment]);

  const executeSubmit = async () => {
    if (!target || !draftKey || submitting) return;

    const xmlContent =
      editorMode === "xml" ? body.trim() : markdownToEdXml(body);

    const draftSnapshot: NewCommentDraft | EditCommentDraft =
      target.mode === "create"
        ? {
            key: draftKey,
            kind: "new-comment",
            courseId,
            threadId: thread.id,
            threadNumber: thread.number,
            threadTitle: thread.title,
            parentCommentId: target.parentComment?.id ?? null,
            parentAuthorName: target.parentAuthorName ?? null,
            commentType: target.parentComment ? "comment" : commentType,
            body,
            editorMode,
            isAnonymous,
            isPrivate,
            updatedAt: Date.now(),
          }
        : {
            key: draftKey,
            kind: "edit-comment",
            courseId,
            threadId: thread.id,
            threadNumber: thread.number,
            threadTitle: thread.title,
            commentId: target.existingComment.id,
            commentType: target.existingComment.type,
            body,
            editorMode,
            isAnonymous: target.existingComment.is_anonymous,
            isPrivate: target.existingComment.is_private,
            updatedAt: Date.now(),
          };

    const actionLabel =
      target.mode === "edit"
        ? target.existingComment.type === "answer"
          ? "answer edit"
          : "comment edit"
        : target.parentComment
          ? "reply"
          : commentType === "answer"
            ? "answer"
            : "comment";

    setSubmitting(true);
    setRetryAttempt(null);
    setErrorMessage(null);

    try {
      const outcome = await submitWithDraftFallback(
        async () => {
          if (target.mode === "create") {
            return await Effect.runPromise(
              postComment(thread.id, {
                type: target.parentComment ? "comment" : commentType,
                content: xmlContent,
                is_anonymous: isAnonymous,
                is_private: isPrivate,
                parent_id: target.parentComment?.id ?? null,
              }),
            );
          }
          return await Effect.runPromise(
            editComment(target.existingComment.id, {
              content: xmlContent,
              type: target.existingComment.type,
              is_anonymous: target.existingComment.is_anonymous,
              is_private: target.existingComment.is_private,
            }),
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
              threadNumber: thread.number,
              draftKey,
            });
            if (!notified) {
              Alert.alert(
                `Failed to send ${actionLabel}`,
                "Network failed after 3 retries. Your message has been returned to drafts.",
              );
            }
          },
        },
      );

      if (outcome.status === "succeeded") {
        const normalized = normalizeMutationComment(
          outcome.result.comment,
          courseId,
        );
        submittedRef.current = true;
        onSuccess(normalized, target.mode);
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
    if (!target || !draftKey) return;
    setErrorMessage(null);

    if (!hasMeaningfulContent(body, editorMode)) {
      setErrorMessage("Please write a message before submitting.");
      return;
    }
    if (editorMode === "xml" && !isValidEdXml(body)) {
      setErrorMessage(
        'Invalid Ed XML. Content must be wrapped in <document version="2.0">...</document>.',
      );
      return;
    }
    if (!isOnline) {
      setErrorMessage(
        "You're offline. Your draft has been saved locally and can be submitted once you reconnect.",
      );
      return;
    }

    if (target.mode === "edit") {
      const kindLabel =
        target.existingComment.type === "answer" ? "answer" : "comment";
      Alert.alert(
        `Send ${kindLabel} edit?`,
        `Update your ${kindLabel} with these changes?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Send",
            onPress: () => {
              void executeSubmit();
            },
          },
        ],
      );
      return;
    }

    const visibilityParts: string[] = [];
    if (isPrivate) visibilityParts.push("private");
    if (isAnonymous) visibilityParts.push("anonymous");
    const visibilityNote =
      visibilityParts.length > 0 ? ` (${visibilityParts.join(", ")})` : "";

    if (parentComment) {
      const author = parentComment.is_anonymous
        ? "Anonymous"
        : (parentAuthorName ?? "this comment");
      Alert.alert(
        "Send reply?",
        `Send your reply to ${author}${visibilityNote}?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Reply",
            onPress: () => {
              void executeSubmit();
            },
          },
        ],
      );
      return;
    }

    const isAnswer = commentType === "answer";
    Alert.alert(
      isAnswer ? "Post answer?" : "Post comment?",
      `Post your ${isAnswer ? "answer" : "comment"} on #${thread.number}${visibilityNote}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: isAnswer ? "Answer" : "Comment",
          onPress: () => {
            void executeSubmit();
          },
        },
      ],
    );
  };

  const iconColor = isDark ? "#f1f5f9" : "#111827";

  return (
    <Modal
      visible={visible && target !== null}
      animationType="slide"
      presentationStyle={Platform.OS === "ios" ? "pageSheet" : "fullScreen"}
      onRequestClose={flushDraftAndClose}
    >
      <KeyboardAvoidingView
        className="flex-1 bg-white dark:bg-black"
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{
          paddingTop: Platform.OS === "android" ? insets.top : 0,
          paddingBottom: insets.bottom,
        }}
      >
        {/* Header */}
        <View className="flex-row items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-neutral-800">
          <View className="flex-1 flex-row items-center gap-x-2 pr-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close composer"
              hitSlop={8}
              onPress={flushDraftAndClose}
              className="rounded-lg p-1.5 active:bg-gray-100 dark:active:bg-neutral-800"
            >
              <XIcon size={22} color={iconColor} />
            </Pressable>
            <View className="min-w-0 flex-1">
              <Text
                numberOfLines={1}
                className="font-display-bold text-lg text-gray-900 dark:text-slate-100"
              >
                {headingTitle}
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
            {isEdit ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  commentType === "answer"
                    ? "Send edited answer"
                    : "Send edited comment"
                }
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
                accessibilityLabel={
                  commentType === "answer"
                    ? "Post answer"
                    : parentComment
                      ? "Send reply"
                      : "Post comment"
                }
                onPress={handleSubmit}
                disabled={submitting || !isOnline}
                className={`flex-row items-center gap-x-1.5 rounded-xl px-3.5 py-2 ${
                  submitting || !isOnline
                    ? "bg-purple-400"
                    : commentType === "answer"
                      ? "bg-green-700 active:bg-green-800"
                      : "bg-[#70069e] active:bg-purple-900"
                }`}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <PaperPlaneTiltIcon size={16} color="white" weight="fill" />
                )}
                <Text className="font-display-semibold text-sm text-white">
                  {submitting
                    ? "Sending..."
                    : commentType === "answer"
                      ? "Answer"
                      : parentComment
                        ? "Reply"
                        : "Comment"}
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
          {/* Child 0: Context, banners, and type selector above Content */}
          <View className="gap-y-4 px-4 pt-4 pb-2">
            {/* Context: thread or parent comment */}
            {parentComment ? (
              <View className="flex-row overflow-hidden rounded-l-sm rounded-r-2xl bg-gray-200 dark:bg-neutral-800">
                <View
                  className="w-2.5 shrink-0"
                  style={{
                    backgroundColor:
                      parentComment.type === "answer" ? "#15803d" : "#70069e",
                  }}
                />
                <View className="min-w-0 flex-1 px-3 py-2.5 pl-2.5">
                  <Text className="font-display-semibold mb-1 text-xs text-gray-600 dark:text-slate-400">
                    Replying to{" "}
                    {parentComment.is_anonymous
                      ? "Anonymous"
                      : (parentAuthorName ?? "Unknown")}
                  </Text>
                  <Text
                    numberOfLines={3}
                    className="font-display text-sm text-gray-900 dark:text-slate-100"
                  >
                    {parentPreviewText || "(Attachment)"}
                  </Text>
                </View>
              </View>
            ) : (
              <View className="flex-row overflow-hidden rounded-l-sm rounded-r-2xl bg-gray-200 dark:bg-neutral-800">
                <View
                  className="w-2.5 shrink-0"
                  style={{
                    backgroundColor:
                      commentType === "answer" ? "#15803d" : "#70069e",
                  }}
                />
                <View className="min-w-0 flex-1 gap-y-1.5 px-3 py-2 pl-2.5">
                  <Text
                    numberOfLines={2}
                    className="font-display-semibold text-xs text-gray-800 dark:text-slate-200"
                  >
                    #{thread.number} · {thread.title}
                  </Text>
                  {isEdit && existingComment && (
                    <View className="flex-row flex-wrap items-center gap-1.5">
                      <View
                        className={`flex-row items-center gap-x-1 rounded-full px-2 py-0.5 ${
                          existingComment.type === "answer"
                            ? "bg-green-100 dark:bg-green-950"
                            : "bg-gray-300 dark:bg-neutral-700"
                        }`}
                      >
                        {renderCommentTypeIcon(
                          existingComment.type,
                          existingComment.type === "answer"
                            ? isDark
                              ? "#86efac"
                              : "#166534"
                            : isDark
                              ? "#e2e8f0"
                              : "#374151",
                          11,
                        )}
                        <Text
                          className={`font-display-semibold text-[11px] ${
                            existingComment.type === "answer"
                              ? "text-green-800 dark:text-green-300"
                              : "text-gray-700 dark:text-slate-200"
                          }`}
                        >
                          {existingComment.type === "answer"
                            ? "Answer"
                            : "Comment"}
                        </Text>
                      </View>
                      {existingComment.is_private ? (
                        <View className="flex-row items-center gap-x-1 rounded-full bg-amber-100 px-2 py-0.5 dark:bg-amber-950">
                          {renderVisibilityIcon("private", "#b45309", 10)}
                          <Text className="font-display-semibold text-[11px] text-amber-800 dark:text-amber-300">
                            Private
                          </Text>
                        </View>
                      ) : existingComment.is_anonymous ? (
                        <View className="flex-row items-center gap-x-1 rounded-full bg-purple-100 px-2 py-0.5 dark:bg-purple-950">
                          {renderVisibilityIcon(
                            "anonymous",
                            isDark ? "#e9d5ff" : "#6b21a8",
                            10,
                          )}
                          <Text className="font-display-semibold text-[11px] text-purple-800 dark:text-purple-200">
                            Anonymous
                          </Text>
                        </View>
                      ) : (
                        <View className="flex-row items-center gap-x-1 rounded-full bg-gray-300 px-2 py-0.5 dark:bg-neutral-700">
                          {renderVisibilityIcon(
                            "public",
                            isDark ? "#e2e8f0" : "#374151",
                            10,
                          )}
                          <Text className="font-display-semibold text-[11px] text-gray-700 dark:text-slate-200">
                            Public
                          </Text>
                        </View>
                      )}
                    </View>
                  )}
                </View>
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
                  {isEdit ? "send changes" : "post"}.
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

            {/* Type & Visibility compact inline dropdowns (create mode only) */}
            {(canChooseAnswerType || showVisibilityDropdown) && (
              <View className="gap-y-2">
                <View className="flex-row items-center gap-x-2">
                  {canChooseAnswerType && (
                    <InlineDropdownTrigger
                      label="Type"
                      valueLabel={
                        commentType === "answer" ? "Answer" : "Comment"
                      }
                      open={openDropdown === "type"}
                      disabled={submitting}
                      leadingIcon={renderCommentTypeIcon(
                        commentType,
                        commentType === "answer"
                          ? isDark
                            ? "#4ade80"
                            : "#15803d"
                          : isDark
                            ? "#c084fc"
                            : "#70069e",
                        13,
                      )}
                      onPress={() =>
                        setOpenDropdown((prev) =>
                          prev === "type" ? null : "type",
                        )
                      }
                    />
                  )}
                  {showVisibilityDropdown && (
                    <InlineDropdownTrigger
                      label="Visibility"
                      valueLabel={formatVisibilityShortLabel(currentVisibility)}
                      open={openDropdown === "visibility"}
                      disabled={submitting}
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
                    options={commentTypeOptions}
                    selectedValue={commentType}
                    disabled={submitting}
                    onSelect={(nextType) => {
                      setCommentType(nextType);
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
                      setIsPrivate(next.isPrivate);
                      setIsAnonymous(next.isAnonymous);
                      setOpenDropdown(null);
                    }}
                  />
                )}
              </View>
            )}
          </View>

          {/* Child 1 (Sticky): Editor mode & formatting bar sits directly above Content and sticks on scroll */}
          <View
            collapsable={false}
            className="bg-white dark:bg-black"
            style={{ zIndex: 10, elevation: 2 }}
          >
            <RichContentToolbar
              activeTab={editorTab}
              editorMode={editorMode}
              showXmlTab={showXmlEditor}
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onSelectTab={handleSelectEditorTab}
              onToolbarAction={(actionId) =>
                editorRef.current?.applyToolbarAction(actionId)
              }
              editable={!submitting}
            />
          </View>

          {/* Child 2: Rich Content Editor & Options */}
          <View className="gap-y-4 px-4 pt-3">
            <RichContentEditor
              ref={editorRef}
              value={body}
              editorMode={editorMode}
              activeTab={editorTab}
              showXmlTab={showXmlEditor}
              onSelectTab={handleSelectEditorTab}
              hideToolbar
              onChangeValue={handleBodyChange}
              onChangeEditorMode={(nextMode, converted) => {
                setEditorMode(nextMode);
                setBodyHistory(createEditorHistory(converted));
              }}
              placeholder={
                commentType === "answer"
                  ? "Write your answer... Markdown formatting is supported."
                  : parentComment
                    ? "Write your reply..."
                    : "Add a comment..."
              }
              courseId={courseId}
              autoFocus={!isEdit}
              editable={!submitting}
              minHeight={200}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
