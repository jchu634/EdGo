import type { Effect } from "effect";
import { useCallback, useMemo, useState } from "react";
import { View } from "react-native";
import { useUniwind } from "uniwind";
import {
  buildCommentConfirmDialog,
  buildCommentDraftSnapshot,
  buildCommentFormSeed,
  type CommentComposerTarget,
  CommentContextCard,
  type CommentFormSeed,
} from "@/src/components/composer/CommentComposerParts";
import { ComposerModalShell } from "@/src/components/composer/ComposerModalShell";
import {
  type ComposerSessionInit,
  useComposerController,
} from "@/src/components/composer/useComposerController";
import {
  buildVisibilityOptions,
  formatVisibilityShortLabel,
  getVisibilityChoice,
  InlineDropdownMenu,
  type InlineDropdownOption,
  InlineDropdownTrigger,
  parseVisibilityChoice,
  renderCommentTypeIcon,
} from "@/src/components/InlineDropdown";
import {
  edXmlToMarkdown,
  edXmlToPlaintext,
  hasMeaningfulContent,
  markdownToEdXml,
} from "@/src/lib/document/markdownToXml";
import {
  type CommentPostType,
  makeEditCommentDraftKey,
  makeNewCommentDraftKey,
} from "@/src/lib/drafts";
import {
  type EdCommentT,
  editComment,
  normalizeMutationComment,
  postComment,
} from "@/src/lib/mutations";
import {
  getCachedCourse,
  getCachedCourseRole,
  isStaffRole,
} from "@/src/lib/storage";
import type { ThreadDetail } from "@/src/lib/thread-detail";
import { useCourseLayout } from "@/src/providers/courseLayoutProvider";

export type { CommentComposerTarget };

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
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const { isWide } = useCourseLayout();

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

  const [initialSeed] = useState<CommentFormSeed>(() =>
    buildCommentFormSeed({ target, draftKey, originalMarkdown }),
  );

  const [commentType, setCommentType] = useState<CommentPostType>(
    initialSeed.commentType,
  );
  const [isAnonymous, setIsAnonymous] = useState(initialSeed.isAnonymous);
  const [isPrivate, setIsPrivate] = useState(initialSeed.isPrivate);
  const [openDropdown, setOpenDropdown] = useState<
    "type" | "visibility" | null
  >(null);

  const sessionIdentity = !visible || !target || !draftKey ? null : draftKey;

  const onReopenSession = useCallback((): ComposerSessionInit => {
    const seed = buildCommentFormSeed({ target, draftKey, originalMarkdown });
    setCommentType(seed.commentType);
    setIsAnonymous(seed.isAnonymous);
    setIsPrivate(seed.isPrivate);
    setOpenDropdown(null);
    return seed.session;
  }, [target, draftKey, originalMarkdown]);

  const metadataAutosaveKey = [commentType, isAnonymous, isPrivate].join("\0");

  const controller = useComposerController<
    Effect.Success<ReturnType<typeof postComment>>
  >({
    visible: visible && target !== null,
    sessionIdentity,
    courseId,
    draftKey,
    metadataAutosaveKey,
    initialSession: initialSeed.session,
    onReopenSession,
    computeBodyDiff: (body) =>
      isEdit && existingComment !== null && body !== originalMarkdown,
    hasChanges: (body) =>
      isEdit
        ? existingComment !== null && body !== originalMarkdown
        : hasMeaningfulContent(body, "markdown"),
    buildDraftSnapshot: (body, now) =>
      buildCommentDraftSnapshot({
        target,
        draftKey,
        courseId,
        thread,
        commentType,
        isAnonymous,
        isPrivate,
        body,
        now,
      }),
    validate: (body) =>
      hasMeaningfulContent(body, "markdown")
        ? null
        : "Please write a message before submitting.",
    buildConfirmDialog: () =>
      buildCommentConfirmDialog({
        target,
        threadNumber: thread.number,
        commentType,
        isPrivate,
        isAnonymous,
        parentComment,
        parentAuthorName,
      }),
    buildSubmission: (body) => {
      if (!target) return null;
      const xmlContent = markdownToEdXml(body);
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

      return {
        effect:
          target.mode === "create"
            ? postComment(thread.id, {
                type: target.parentComment ? "comment" : commentType,
                content: xmlContent,
                is_anonymous: isAnonymous,
                is_private: isPrivate,
                parent_id: target.parentComment?.id ?? null,
              })
            : editComment(target.existingComment.id, {
                content: xmlContent,
                type: target.existingComment.type,
                is_anonymous: target.existingComment.is_anonymous,
                is_private: target.existingComment.is_private,
              }),
        actionLabel,
        threadNumber: thread.number,
        onSucceeded: (result) => {
          const normalized = normalizeMutationComment(result.comment, courseId);
          onSuccess(normalized, target.mode);
        },
      };
    },
    onClose,
  });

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

  const headingTitle = !target
    ? ""
    : target.mode === "edit"
      ? commentType === "answer"
        ? "Edit Answer"
        : "Edit Comment"
      : target.parentComment
        ? `Reply to ${target.parentAuthorName ?? "Comment"}`
        : commentType === "answer"
          ? "Answer"
          : "Comment";

  const parentPreviewText = useMemo(() => {
    if (!parentComment) return null;
    const plain =
      parentComment.document?.trim() || edXmlToPlaintext(parentComment.content);
    return plain.length > 180 ? `${plain.slice(0, 177)}...` : plain;
  }, [parentComment]);

  const showDiscardButton = isEdit
    ? controller.hasBodyDiff || controller.restoredFromDraft
    : controller.hasBodyContent || controller.restoredFromDraft;

  return (
    <ComposerModalShell
      visible={visible && target !== null}
      courseId={courseId}
      title={headingTitle}
      isEdit={isEdit}
      showDiscardButton={showDiscardButton}
      submitButton={
        isEdit
          ? {
              accessibilityLabel:
                commentType === "answer"
                  ? "Send edited answer"
                  : "Send edited comment",
              iconOnly: true,
            }
          : {
              accessibilityLabel:
                commentType === "answer"
                  ? "Post answer"
                  : parentComment
                    ? "Send reply"
                    : "Post comment",
              label:
                commentType === "answer"
                  ? "Answer"
                  : parentComment
                    ? "Reply"
                    : "Comment",
              submittingLabel: "Sending...",
              tone: commentType === "answer" ? "green" : "purple",
            }
      }
      controller={controller}
      editorPlaceholder={
        commentType === "answer"
          ? "Write your answer..."
          : parentComment
            ? "Write your reply..."
            : "Add a comment..."
      }
      editorAutoFocus={!isEdit}
      editorMinHeight={isWide ? 320 : 200}
      beforeBanners={
        <CommentContextCard
          thread={thread}
          parentComment={parentComment}
          parentAuthorName={parentAuthorName}
          parentPreviewText={parentPreviewText}
          commentType={commentType}
          isEdit={isEdit}
          existingComment={existingComment}
          isDark={isDark}
        />
      }
      headerFields={
        canChooseAnswerType || showVisibilityDropdown ? (
          <View className="gap-y-2">
            <View className="flex-row items-center gap-x-2">
              {canChooseAnswerType && (
                <InlineDropdownTrigger
                  label="Type"
                  valueLabel={commentType === "answer" ? "Answer" : "Comment"}
                  open={openDropdown === "type"}
                  disabled={controller.submitting}
                  onPress={() =>
                    setOpenDropdown((prev) => (prev === "type" ? null : "type"))
                  }
                />
              )}
              {showVisibilityDropdown && (
                <InlineDropdownTrigger
                  label="Visibility"
                  valueLabel={formatVisibilityShortLabel(currentVisibility)}
                  open={openDropdown === "visibility"}
                  disabled={controller.submitting}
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
                disabled={controller.submitting}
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
                disabled={controller.submitting}
                onSelect={(choice) => {
                  const next = parseVisibilityChoice(choice);
                  setIsPrivate(next.isPrivate);
                  setIsAnonymous(next.isAnonymous);
                  setOpenDropdown(null);
                }}
              />
            )}
          </View>
        ) : undefined
      }
    />
  );
}
