import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import CommentComposerModal, {
  type CommentComposerTarget,
} from "@/src/components/CommentComposerModal";
import {
  type CommentActions,
  type CommentType,
  findCommentById,
  renderComment,
} from "@/src/components/ThreadComments";
import ThreadFullscreenButton from "@/src/components/ThreadFullscreenButton";
import { useThreadDrafts } from "@/src/hooks/useDrafts";
import { useMaxThreadNumber } from "@/src/hooks/useMaxThreadNumber";
import { useThreadDetail } from "@/src/hooks/useThreadDetail";
import { useThreadVotes } from "@/src/hooks/useThreadVotes";
import { parseEdXmlToAst } from "@/src/lib/edDocument";
import {
  applyCommentEditToDetail,
  type EdCommentT,
  incrementThreadReplyCountInDb,
  insertCommentIntoDetail,
  persistUpdatedThreadDetailCache,
} from "@/src/lib/mutations";
import {
  getCachedCourse,
  getCachedCourseRole,
  getCurrentUserId,
  getCurrentUserSummary,
  isStaffRole,
} from "@/src/lib/storage";
import { useCourseLayout } from "@/src/providers/courseLayoutProvider";
import { useDb } from "@/src/providers/dbProvider";

export default function CommentThreadPage() {
  const { isWide } = useCourseLayout();
  const { courseid, thread, commentid } = useLocalSearchParams();
  const courseIdNum = Number(Array.isArray(courseid) ? courseid[0] : courseid);
  const threadNumber = Number(Array.isArray(thread) ? thread[0] : thread);
  const commentIdNum = Number(
    Array.isArray(commentid) ? commentid[0] : commentid,
  );
  const db = useDb();
  const maxThreadNumber = useMaxThreadNumber(courseIdNum, threadNumber);

  const {
    thread: t,
    usersMap,
    parsedXmlMap,
    loading,
    isHidden,
    reload,
    applyLocalMutation,
  } = useThreadDetail(courseIdNum, threadNumber, { sendViewed: false });
  const { commentVotes, commentVoteCounts, toggleCommentVote } = useThreadVotes(
    t,
    db,
    isHidden,
  );

  const [commentTarget, setCommentTarget] =
    useState<CommentComposerTarget | null>(null);
  const threadDrafts = useThreadDrafts(courseIdNum, t?.id ?? null);

  const course = useMemo(() => getCachedCourse(courseIdNum), [courseIdNum]);
  const courseRole = useMemo(
    () => getCachedCourseRole(courseIdNum),
    [courseIdNum],
  );
  const staff = isStaffRole(courseRole);
  const currentUserId = getCurrentUserId();

  const draftIndicators = useMemo(() => {
    const replyDraftParentIds = new Set<number>();
    const editDraftCommentIds = new Set<number>();
    for (const d of threadDrafts) {
      if (d.kind === "new-comment" && d.parentCommentId !== null) {
        replyDraftParentIds.add(d.parentCommentId);
      } else if (d.kind === "edit-comment") {
        editDraftCommentIds.add(d.commentId);
      }
    }
    return { replyDraftParentIds, editDraftCommentIds };
  }, [threadDrafts]);

  if (loading && !t) {
    return (
      <View className="flex h-full items-center justify-center bg-white dark:bg-black">
        <ActivityIndicator size="large" color="#70069e" />
      </View>
    );
  }

  if (!t) {
    return (
      <View className="flex h-full items-center justify-center bg-white dark:bg-black">
        <Text className="font-display text-gray-500">
          Thread not found, You may be offline
        </Text>
      </View>
    );
  }

  const allComments = [...t.comments, ...t.answers];
  const targetComment = findCommentById(allComments, commentIdNum);

  if (!targetComment) {
    return (
      <View className="flex h-full items-center justify-center bg-white dark:bg-black">
        <Text className="font-display text-gray-500">Comment not found</Text>
      </View>
    );
  }

  const isCourseReadonly =
    Boolean(course?.settings.discussion.readonly) && !staff;
  const isThreadLocked = Boolean(t.is_locked) && !staff;
  const canReply = !isHidden && !isCourseReadonly && !isThreadLocked;

  const commentActions: CommentActions = {
    canReply,
    canEdit: (comment: CommentType) =>
      !isHidden &&
      !isCourseReadonly &&
      (staff || (currentUserId !== null && comment.user_id === currentUserId)),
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
  };

  const handleCommentSuccess = (
    comment: EdCommentT,
    mutationMode: "create" | "edit",
  ) => {
    const mergedDetail =
      mutationMode === "create"
        ? insertCommentIntoDetail(t, comment)
        : applyCommentEditToDetail(t, comment);
    const xmlKey = `comment-${comment.id}`;
    const parsedComment = parseEdXmlToAst(comment.content);

    persistUpdatedThreadDetailCache(
      db,
      courseIdNum,
      threadNumber,
      mergedDetail,
      [{ key: xmlKey, content: comment.content }],
    ).catch((err) => {
      console.warn("[CommentThread] Failed to persist comment cache:", err);
    });

    if (mutationMode === "create") {
      incrementThreadReplyCountInDb(db, t.id, comment.type === "answer").catch(
        (err) => {
          console.warn("[CommentThread] Failed to increment replyCount:", err);
        },
      );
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
  };

  return (
    <View className="flex-1 bg-white dark:bg-black">
      <ScrollView
        className="flex h-full bg-white dark:bg-black"
        contentContainerStyle={isWide ? { paddingBottom: 88 } : undefined}
      >
        <View className="p-4">
          {isWide && (
            <View className="mb-3 flex-row items-start justify-between">
              <Text className="font-display-bold mr-2 flex-1 text-xl dark:text-slate-100">
                {t.title}
              </Text>
              <ThreadFullscreenButton />
            </View>
          )}
          {renderComment(
            targetComment,
            usersMap,
            parsedXmlMap,
            courseIdNum,
            threadNumber,
            0,
            commentVotes,
            commentVoteCounts,
            toggleCommentVote,
            maxThreadNumber,
            commentActions,
          )}
        </View>
      </ScrollView>

      {commentTarget !== null && (
        <CommentComposerModal
          visible
          courseId={courseIdNum}
          thread={t}
          target={commentTarget}
          onClose={() => setCommentTarget(null)}
          onSuccess={handleCommentSuccess}
        />
      )}
    </View>
  );
}
