import { useLocalSearchParams } from "expo-router";
import { useCallback, useMemo } from "react";
import { ActivityIndicator, FlatList, Text, View } from "react-native";
import CommentComposerModal from "@/src/components/CommentComposerModal";
import {
  CommentItem,
  ContinueThreadRow,
  type FlattenedCommentRow,
  findCommentById,
  flattenCommentTree,
} from "@/src/components/ThreadComments";
import ThreadFullscreenButton from "@/src/components/ThreadFullscreenButton";
import { useThreadCommentController } from "@/src/hooks/threads/useThreadCommentController";
import { useThreadDetail } from "@/src/hooks/threads/useThreadDetail";
import { useThreadVotes } from "@/src/hooks/threads/useThreadVotes";
import { useMaxThreadNumber } from "@/src/hooks/useMaxThreadNumber";
import type { RenderXmlContext } from "@/src/lib/document/xmlAst";
import { useCourseLayout } from "@/src/providers/courseLayoutProvider";

export default function CommentThreadPage() {
  const { isWide } = useCourseLayout();
  const { courseid, thread, commentid } = useLocalSearchParams();
  const courseIdNum = Number(Array.isArray(courseid) ? courseid[0] : courseid);
  const threadNumber = Number(Array.isArray(thread) ? thread[0] : thread);
  const commentIdNum = Number(
    Array.isArray(commentid) ? commentid[0] : commentid,
  );
  const maxThreadNumber = useMaxThreadNumber(courseIdNum, threadNumber);
  const renderContext = useMemo<RenderXmlContext>(
    () => ({
      courseId: courseIdNum,
      maxThreadNumber,
    }),
    [courseIdNum, maxThreadNumber],
  );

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
    isHidden,
  );

  const {
    commentTarget,
    setCommentTarget,
    draftIndicators,
    canReply,
    canEditComment,
    handleReplyComment,
    handleEditComment,
    handleCommentSuccess,
  } = useThreadCommentController({
    courseId: courseIdNum,
    threadNumber,
    thread: t,
    isHidden,
    applyLocalMutation,
    reload,
    logPrefix: "[CommentThread]",
  });

  const targetComment = useMemo(() => {
    if (!t) return null;
    return findCommentById([...t.comments, ...t.answers], commentIdNum);
  }, [t, commentIdNum]);

  const rows = useMemo<FlattenedCommentRow[]>(
    () => (targetComment ? flattenCommentTree([targetComment]) : []),
    [targetComment],
  );

  const renderRow = useCallback(
    ({ item }: { item: FlattenedCommentRow }) => {
      if (item.kind === "continue") {
        return (
          <ContinueThreadRow
            courseId={courseIdNum}
            threadNumber={threadNumber}
            parentCommentId={item.parentCommentId}
            depth={item.depth}
            ancestorHasMore={item.ancestorHasMore}
            isLastInRootSubtree={item.isLastInRootSubtree}
          />
        );
      }

      const { comment } = item;
      const author = usersMap.get(comment.user_id);
      const authorName = comment.is_anonymous
        ? "Anonymous"
        : (author?.name ?? "Unknown");
      const authorAvatar = comment.is_anonymous
        ? null
        : (author?.avatar ?? null);

      return (
        <CommentItem
          comment={comment}
          authorName={authorName}
          authorAvatar={authorAvatar}
          parsedXml={parsedXmlMap.get(`comment-${comment.id}`)}
          renderContext={renderContext}
          depth={item.depth}
          ancestorHasMore={item.ancestorHasMore}
          isLastSibling={item.isLastSibling}
          isLastInRootSubtree={item.isLastInRootSubtree}
          isVoted={commentVotes.get(comment.id) ?? false}
          voteCount={commentVoteCounts.get(comment.id) ?? comment.vote_count}
          canReply={canReply}
          canEdit={canEditComment(comment)}
          hasReplyDraft={draftIndicators.replyDraftParentIds.has(comment.id)}
          hasEditDraft={draftIndicators.editDraftCommentIds.has(comment.id)}
          onVoteToggle={toggleCommentVote}
          onReply={handleReplyComment}
          onEdit={handleEditComment}
        />
      );
    },
    [
      courseIdNum,
      threadNumber,
      usersMap,
      parsedXmlMap,
      renderContext,
      commentVotes,
      commentVoteCounts,
      canReply,
      canEditComment,
      draftIndicators,
      toggleCommentVote,
      handleReplyComment,
      handleEditComment,
    ],
  );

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

  if (!targetComment) {
    return (
      <View className="flex h-full items-center justify-center bg-white dark:bg-black">
        <Text className="font-display text-gray-500">Comment not found</Text>
      </View>
    );
  }

  const listHeader = isWide ? (
    <View className="mb-3 flex-row items-start justify-between">
      <Text className="font-display-bold mr-2 flex-1 text-xl dark:text-slate-100">
        {t.title}
      </Text>
      <ThreadFullscreenButton />
    </View>
  ) : undefined;

  return (
    <View className="flex-1 bg-white dark:bg-black">
      <FlatList
        data={rows}
        keyExtractor={(item) => item.key}
        renderItem={renderRow}
        ListHeaderComponent={listHeader}
        className="flex-1 bg-white dark:bg-black"
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 16,
          paddingBottom: isWide ? 88 : 16,
        }}
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        windowSize={5}
        updateCellsBatchingPeriod={50}
      />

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
