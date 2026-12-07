import { Text, View } from "react-native";
import type { ComposerSessionInit } from "@/src/components/composer/useComposerController";
import type { ConfirmDialogConfig } from "@/src/components/Dialog";
import {
  renderCommentTypeIcon,
  renderVisibilityIcon,
} from "@/src/components/InlineDropdown";
import type { CommentType } from "@/src/components/ThreadComments";
import {
  type CommentPostType,
  type EditCommentDraft,
  getDraft,
  type NewCommentDraft,
} from "@/src/lib/drafts";
import type { ThreadDetail } from "@/src/lib/thread-detail";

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

export interface CommentFormSeed {
  commentType: CommentPostType;
  isAnonymous: boolean;
  isPrivate: boolean;
  session: ComposerSessionInit;
}

export function buildCommentFormSeed(params: {
  target: CommentComposerTarget | null;
  draftKey: string | null;
  originalMarkdown: string;
}): CommentFormSeed {
  const { target, draftKey, originalMarkdown } = params;
  if (!target || !draftKey) {
    return {
      commentType: "comment",
      isAnonymous: false,
      isPrivate: false,
      session: {
        initialBody: "",
        restoredFromDraft: false,
        draftSavedAt: null,
        hasBodyDiff: false,
      },
    };
  }

  const saved = getDraft(draftKey);
  if (target.mode === "create") {
    if (saved && saved.kind === "new-comment") {
      return {
        commentType: target.parentComment ? "comment" : saved.commentType,
        isAnonymous: saved.isAnonymous,
        isPrivate: saved.isPrivate,
        session: {
          initialBody: saved.body,
          restoredFromDraft: true,
          draftSavedAt: saved.updatedAt,
          hasBodyDiff: false,
        },
      };
    }
    return {
      commentType: target.parentComment ? "comment" : target.defaultType,
      isAnonymous: false,
      isPrivate: false,
      session: {
        initialBody: "",
        restoredFromDraft: false,
        draftSavedAt: null,
        hasBodyDiff: false,
      },
    };
  }

  const lockedType = target.existingComment.type;
  const lockedAnonymous = target.existingComment.is_anonymous;
  const lockedPrivate = target.existingComment.is_private;
  if (saved && saved.kind === "edit-comment") {
    return {
      commentType: lockedType,
      isAnonymous: lockedAnonymous,
      isPrivate: lockedPrivate,
      session: {
        initialBody: saved.body,
        restoredFromDraft: true,
        draftSavedAt: saved.updatedAt,
        hasBodyDiff: saved.body !== originalMarkdown,
      },
    };
  }

  return {
    commentType: lockedType,
    isAnonymous: lockedAnonymous,
    isPrivate: lockedPrivate,
    session: {
      initialBody: originalMarkdown,
      restoredFromDraft: false,
      draftSavedAt: null,
      hasBodyDiff: false,
    },
  };
}

export function buildCommentDraftSnapshot(params: {
  target: CommentComposerTarget | null;
  draftKey: string | null;
  courseId: number;
  thread: ThreadDetail;
  commentType: CommentPostType;
  isAnonymous: boolean;
  isPrivate: boolean;
  body: string;
  now: number;
}): NewCommentDraft | EditCommentDraft | null {
  const {
    target,
    draftKey,
    courseId,
    thread,
    commentType,
    isAnonymous,
    isPrivate,
    body,
    now,
  } = params;
  if (!target || !draftKey) return null;

  if (target.mode === "create") {
    return {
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
      editorMode: "markdown",
      isAnonymous,
      isPrivate,
      updatedAt: now,
    };
  }

  return {
    key: draftKey,
    kind: "edit-comment",
    courseId,
    threadId: thread.id,
    threadNumber: thread.number,
    threadTitle: thread.title,
    commentId: target.existingComment.id,
    commentType: target.existingComment.type,
    body,
    editorMode: "markdown",
    isAnonymous: target.existingComment.is_anonymous,
    isPrivate: target.existingComment.is_private,
    updatedAt: now,
  };
}

export function buildCommentConfirmDialog(params: {
  target: CommentComposerTarget | null;
  threadNumber: number;
  commentType: CommentPostType;
  isPrivate: boolean;
  isAnonymous: boolean;
  parentComment: CommentType | null;
  parentAuthorName: string | null;
}): Omit<ConfirmDialogConfig, "onConfirm"> {
  const {
    target,
    threadNumber,
    commentType,
    isPrivate,
    isAnonymous,
    parentComment,
    parentAuthorName,
  } = params;

  if (target?.mode === "edit") {
    const kindLabel =
      target.existingComment.type === "answer" ? "answer" : "comment";
    return {
      title: `Update ${kindLabel}?`,
      message: `Update your ${kindLabel} with these changes?`,
      variant: "default",
      confirmLabel: "Update",
      cancelLabel: "Cancel",
    };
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
    return {
      title: "Send reply?",
      message: `Send your reply to ${author}${visibilityNote}?`,
      variant: "default",
      confirmLabel: "Reply",
      cancelLabel: "Cancel",
    };
  }

  const isAnswer = commentType === "answer";
  return {
    title: isAnswer ? "Post answer?" : "Post comment?",
    message: `Post your ${isAnswer ? "answer" : "comment"} on #${threadNumber}${visibilityNote}?`,
    variant: "default",
    confirmLabel: isAnswer ? "Answer" : "Comment",
    cancelLabel: "Cancel",
  };
}

export function CommentContextCard({
  thread,
  parentComment,
  parentAuthorName,
  parentPreviewText,
  commentType,
  isEdit,
  existingComment,
  isDark,
}: {
  thread: ThreadDetail;
  parentComment: CommentType | null;
  parentAuthorName: string | null;
  parentPreviewText: string | null;
  commentType: CommentPostType;
  isEdit: boolean;
  existingComment: CommentType | null;
  isDark: boolean;
}) {
  if (parentComment) {
    return (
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
    );
  }

  return (
    <View className="flex-row overflow-hidden rounded-l-sm rounded-r-2xl bg-gray-200 dark:bg-neutral-800">
      <View
        className="w-2.5 shrink-0"
        style={{
          backgroundColor: commentType === "answer" ? "#15803d" : "#70069e",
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
                {existingComment.type === "answer" ? "Answer" : "Comment"}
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
  );
}
