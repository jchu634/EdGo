import { useCallback, useMemo, useState } from "react";
import type { CommentComposerTarget } from "@/src/components/CommentComposerModal";
import type {
  CommentActions,
  CommentType,
} from "@/src/components/ThreadComments";
import { useThreadDrafts } from "@/src/hooks/useDrafts";
import { parseEdXmlToAst } from "@/src/lib/edDocument";
import { useAppRuntime } from "@/src/lib/effect/runtime";
import {
  applyCommentEditToDetail,
  applyThreadEditToDetail,
  type EdCommentT,
  incrementThreadReplyCountInDb,
  insertCommentIntoDetail,
  type PostThreadResponseThreadT,
  persistUpdatedThreadDetailCache,
} from "@/src/lib/mutations";
import {
  getCachedCourse,
  getCachedCourseRole,
  getCurrentUserId,
  getCurrentUserSummary,
  isStaffRole,
} from "@/src/lib/storage";
import type { ThreadDetail, ThreadDetailData } from "@/src/lib/thread-detail";

export interface UseThreadCommentControllerOptions {
  courseId: number;
  threadNumber: number;
  thread: ThreadDetail | null;
  isHidden: boolean;
  applyLocalMutation: (
    updater: (prev: ThreadDetailData) => ThreadDetailData,
  ) => void;
  reload: () => void;
  logPrefix?: string;
}

export function useThreadCommentController({
  courseId,
  threadNumber,
  thread,
  isHidden,
  applyLocalMutation,
  reload,
  logPrefix = "[Thread]",
}: UseThreadCommentControllerOptions) {
  const runtime = useAppRuntime();
  const [commentTarget, setCommentTarget] =
    useState<CommentComposerTarget | null>(null);

  const threadDrafts = useThreadDrafts(courseId, thread?.id ?? null);

  const course = useMemo(() => getCachedCourse(courseId), [courseId]);
  const courseRole = useMemo(() => getCachedCourseRole(courseId), [courseId]);
  const staff = isStaffRole(courseRole);
  const currentUserId = getCurrentUserId();

  const draftIndicators = useMemo(() => {
    let hasEditThreadDraft = false;
    let rootCommentDraftType: "comment" | "answer" | null = null;
    const replyDraftParentIds = new Set<number>();
    const editDraftCommentIds = new Set<number>();

    for (const d of threadDrafts) {
      if (d.kind === "edit-thread") {
        hasEditThreadDraft = true;
      } else if (d.kind === "new-comment") {
        if (d.parentCommentId === null) {
          rootCommentDraftType = d.commentType;
        } else {
          replyDraftParentIds.add(d.parentCommentId);
        }
      } else if (d.kind === "edit-comment") {
        editDraftCommentIds.add(d.commentId);
      }
    }

    return {
      hasEditThreadDraft,
      rootCommentDraftType,
      replyDraftParentIds,
      editDraftCommentIds,
    };
  }, [threadDrafts]);

  const isCourseReadonly =
    Boolean(course?.settings.discussion.readonly) && !staff;
  const isThreadLocked = Boolean(thread?.is_locked) && !staff;
  const canReply = !isHidden && !isCourseReadonly && !isThreadLocked;
  const canEditThread =
    !isHidden &&
    !isCourseReadonly &&
    Boolean(thread) &&
    (staff || (currentUserId !== null && thread?.user_id === currentUserId));

  const commentActions = useMemo<CommentActions>(
    () => ({
      canReply,
      canEdit: (comment: CommentType) =>
        !isHidden &&
        !isCourseReadonly &&
        (staff ||
          (currentUserId !== null && comment.user_id === currentUserId)),
      onReply: (comment: CommentType, authorName: string) => {
        setCommentTarget({
          mode: "create",
          defaultType: "comment",
          parentComment: comment,
          parentAuthorName: authorName,
        });
      },
      onEdit: (comment: CommentType) => {
        setCommentTarget({
          mode: "edit",
          existingComment: comment,
        });
      },
      hasReplyDraft: (commentId: number) =>
        draftIndicators.replyDraftParentIds.has(commentId),
      hasEditDraft: (commentId: number) =>
        draftIndicators.editDraftCommentIds.has(commentId),
    }),
    [
      canReply,
      isHidden,
      isCourseReadonly,
      staff,
      currentUserId,
      draftIndicators,
    ],
  );

  const handleThreadEditSuccess = useCallback(
    (updated: PostThreadResponseThreadT) => {
      if (!thread) return;
      const mergedDetail = applyThreadEditToDetail(thread, updated);
      const parsedMain = parseEdXmlToAst(updated.content);

      runtime
        .runPromise(
          persistUpdatedThreadDetailCache(
            courseId,
            threadNumber,
            mergedDetail,
            [{ key: "main", content: updated.content }],
          ),
        )
        .catch((err) => {
          console.warn(
            `${logPrefix} Failed to persist edited thread cache:`,
            err,
          );
        });

      applyLocalMutation((prev) => {
        const nextXmlMap = new Map(prev.parsedXmlMap);
        if (parsedMain) nextXmlMap.set("main", parsedMain);
        return {
          ...prev,
          thread: mergedDetail,
          parsedXmlMap: nextXmlMap,
        };
      });
      reload();
    },
    [
      runtime,
      thread,
      courseId,
      threadNumber,
      logPrefix,
      applyLocalMutation,
      reload,
    ],
  );

  const handleCommentSuccess = useCallback(
    (comment: EdCommentT, mutationMode: "create" | "edit") => {
      if (!thread) return;
      const mergedDetail =
        mutationMode === "create"
          ? insertCommentIntoDetail(thread, comment)
          : applyCommentEditToDetail(thread, comment);
      const xmlKey = `comment-${comment.id}`;
      const parsedComment = parseEdXmlToAst(comment.content);

      runtime
        .runPromise(
          persistUpdatedThreadDetailCache(
            courseId,
            threadNumber,
            mergedDetail,
            [{ key: xmlKey, content: comment.content }],
          ),
        )
        .catch((err) => {
          console.warn(`${logPrefix} Failed to persist comment cache:`, err);
        });

      if (mutationMode === "create") {
        runtime
          .runPromise(
            incrementThreadReplyCountInDb(thread.id, comment.type === "answer"),
          )
          .catch((err) => {
            console.warn(
              `${logPrefix} Failed to increment local replyCount:`,
              err,
            );
          });
      }

      const currentUser = getCurrentUserSummary();
      applyLocalMutation((prev) => {
        const nextXmlMap = new Map(prev.parsedXmlMap);
        if (parsedComment) nextXmlMap.set(xmlKey, parsedComment);
        const nextUsersMap = new Map(prev.usersMap);
        if (currentUser && !nextUsersMap.has(currentUser.id)) {
          nextUsersMap.set(currentUser.id, {
            name: currentUser.name,
            avatar: currentUser.avatar,
          });
        }
        return {
          thread: mergedDetail,
          usersMap: nextUsersMap,
          parsedXmlMap: nextXmlMap,
        };
      });

      setCommentTarget(null);
      reload();
    },
    [
      runtime,
      thread,
      courseId,
      threadNumber,
      logPrefix,
      applyLocalMutation,
      reload,
    ],
  );

  return {
    commentTarget,
    setCommentTarget,
    draftIndicators,
    isCourseReadonly,
    isThreadLocked,
    canReply,
    canEditThread,
    commentActions,
    handleThreadEditSuccess,
    handleCommentSuccess,
  };
}
