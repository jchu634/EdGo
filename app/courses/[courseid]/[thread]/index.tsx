import * as Linking from "expo-linking";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  ArrowSquareOutIcon,
  ChatCircleIcon,
  CheckCircleIcon,
  EyeIcon,
  HeartIcon,
  LockIcon,
  MedalIcon,
  PencilSimpleIcon,
  PushPinIcon,
  StarIcon,
} from "phosphor-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  Text,
  View,
} from "react-native";
import { useUniwind } from "uniwind";
import CommentComposerModal from "@/src/components/CommentComposerModal";
import MarkdownContent from "@/src/components/MarkdownContent";
import {
  AnimatedToggleIcon,
  CommentItem,
  ContinueThreadRow,
  type FlattenedCommentRow,
  findCommentById,
  flattenCommentTree,
} from "@/src/components/ThreadComments";
import ThreadComposerModal from "@/src/components/ThreadComposerModal";
import ThreadFullscreenButton from "@/src/components/ThreadFullscreenButton";
import { useThreadCommentController } from "@/src/hooks/threads/useThreadCommentController";
import { useThreadDetail } from "@/src/hooks/threads/useThreadDetail";
import { useThreadVotes } from "@/src/hooks/threads/useThreadVotes";
import { useMaxThreadNumber } from "@/src/hooks/useMaxThreadNumber";
import type { RenderXmlContext } from "@/src/lib/document/xmlAst";
import { getDraft } from "@/src/lib/drafts";
import type { PostThreadResponseThreadT } from "@/src/lib/mutations";
import { settings } from "@/src/lib/storage";
import { useCourseLayout } from "@/src/providers/courseLayoutProvider";

type ThreadFeedRow =
  | {
      readonly kind: "section";
      readonly key: "answers-header" | "comments-header";
      readonly section: "answers" | "comments";
      readonly count: number;
      readonly addTopSpacing: boolean;
    }
  | FlattenedCommentRow;

export default function ThreadPage() {
  const router = useRouter();
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const { isWide } = useCourseLayout();
  const { courseid, thread, openDraft } = useLocalSearchParams();
  const courseIdNum = Number(Array.isArray(courseid) ? courseid[0] : courseid);
  const threadNumber = Number(Array.isArray(thread) ? thread[0] : thread);
  const openDraftKey = Array.isArray(openDraft) ? openDraft[0] : openDraft;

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
  } = useThreadDetail(courseIdNum, threadNumber);
  const {
    isStarred,
    starCount,
    isVoted,
    voteCount,
    commentVotes,
    commentVoteCounts,
    toggleStar,
    toggleVote,
    toggleCommentVote,
  } = useThreadVotes(t, isHidden);

  const [editThreadOpen, setEditThreadOpen] = useState(false);
  const consumedDraftParamRef = useRef<string | null>(null);

  const {
    commentTarget,
    setCommentTarget,
    draftIndicators,
    isThreadLocked,
    canReply,
    canEditThread,
    canEditComment,
    handleReplyComment,
    handleEditComment,
    handleThreadEditSuccess: applyThreadEditSuccess,
    handleCommentSuccess,
  } = useThreadCommentController({
    courseId: courseIdNum,
    threadNumber,
    thread: t,
    isHidden,
    applyLocalMutation,
    reload,
    logPrefix: "[Thread]",
  });

  // Auto-open composer when navigated from DraftsModal with ?openDraft=<key>
  useEffect(() => {
    if (!t || !openDraftKey || consumedDraftParamRef.current === openDraftKey) {
      return;
    }
    const draft = getDraft(openDraftKey);
    if (!draft) return;
    consumedDraftParamRef.current = openDraftKey;

    if (draft.kind === "edit-thread" && draft.threadId === t.id) {
      setEditThreadOpen(true);
    } else if (draft.kind === "new-comment" && draft.threadId === t.id) {
      if (draft.parentCommentId !== null) {
        const all = [...t.comments, ...t.answers];
        const parent = findCommentById(all, draft.parentCommentId);
        if (parent) {
          const parentAuthor = parent.is_anonymous
            ? "Anonymous"
            : (usersMap.get(parent.user_id)?.name ??
              draft.parentAuthorName ??
              "Unknown");
          setCommentTarget({
            mode: "create",
            defaultType: "comment",
            parentComment: parent,
            parentAuthorName: parentAuthor,
          });
        }
      } else {
        setCommentTarget({
          mode: "create",
          defaultType: draft.commentType,
          parentComment: null,
        });
      }
    } else if (draft.kind === "edit-comment" && draft.threadId === t.id) {
      const all = [...t.comments, ...t.answers];
      const existing = findCommentById(all, draft.commentId);
      if (existing) {
        setCommentTarget({
          mode: "edit",
          existingComment: existing,
        });
      }
    }

    router.setParams({ openDraft: undefined });
  }, [t, openDraftKey, usersMap, router, setCommentTarget]);

  const isQuestion = t?.type === "question";

  const { answersCount, commentsCount, feedRows } = useMemo(() => {
    if (!t) {
      return {
        answersCount: 0,
        commentsCount: 0,
        feedRows: [] as ThreadFeedRow[],
      };
    }
    const answers = [
      ...t.answers,
      ...t.comments.filter((c) => c.type === "answer"),
    ];
    const comments = t.comments.filter((c) => c.type === "comment");
    const rows: ThreadFeedRow[] = [];
    const showAnswersSection = answers.length > 0 || (isQuestion && canReply);
    const showCommentsSection = comments.length > 0 || canReply;

    if (showAnswersSection) {
      rows.push({
        kind: "section",
        key: "answers-header",
        section: "answers",
        count: answers.length,
        addTopSpacing: false,
      });
      rows.push(...flattenCommentTree(answers));
    }

    if (showCommentsSection) {
      rows.push({
        kind: "section",
        key: "comments-header",
        section: "comments",
        count: comments.length,
        addTopSpacing: showAnswersSection,
      });
      rows.push(...flattenCommentTree(comments));
    }

    return {
      answersCount: answers.length,
      commentsCount: comments.length,
      feedRows: rows,
    };
  }, [t, isQuestion, canReply]);

  const renderFeedRow = useCallback(
    ({ item }: { item: ThreadFeedRow }) => {
      if (item.kind === "section") {
        if (item.section === "answers") {
          return (
            <View className="mb-2 flex-row items-center justify-between">
              <Text className="font-display-bold text-base text-green-700 dark:text-green-400">
                Answers ({item.count})
              </Text>
              {isQuestion && canReply && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    draftIndicators.rootCommentDraftType === "answer"
                      ? "Answer (draft saved)"
                      : "Answer"
                  }
                  hitSlop={6}
                  onPress={() =>
                    setCommentTarget({
                      mode: "create",
                      defaultType: "answer",
                      parentComment: null,
                    })
                  }
                  className="flex-row items-center gap-x-1 rounded-lg bg-green-700 px-2.5 py-1 active:bg-green-800"
                >
                  <Text className="font-display-semibold text-xs text-white">
                    Answer
                  </Text>
                  {draftIndicators.rootCommentDraftType === "answer" && (
                    <View className="ml-0.5 size-1.5 rounded-full bg-amber-300" />
                  )}
                </Pressable>
              )}
            </View>
          );
        }

        return (
          <View
            className={
              item.addTopSpacing
                ? "mt-4 mb-2 flex-row items-center justify-between"
                : "mb-2 flex-row items-center justify-between"
            }
          >
            <Text className="font-display-bold text-base text-gray-700 dark:text-slate-300">
              Comments ({item.count})
            </Text>
            {canReply && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  draftIndicators.rootCommentDraftType === "comment"
                    ? "Comment (draft saved)"
                    : "Comment"
                }
                hitSlop={6}
                onPress={() =>
                  setCommentTarget({
                    mode: "create",
                    defaultType: "comment",
                    parentComment: null,
                  })
                }
                className="flex-row items-center gap-x-1 rounded-lg bg-[#70069e] px-2.5 py-1 active:bg-purple-900"
              >
                <ChatCircleIcon size={14} color="white" weight="fill" />
                <Text className="font-display-semibold text-xs text-white">
                  Comment
                </Text>
                {draftIndicators.rootCommentDraftType === "comment" && (
                  <View className="ml-0.5 size-1.5 rounded-full bg-amber-300" />
                )}
              </Pressable>
            )}
          </View>
        );
      }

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
      const commentAuthor = usersMap.get(comment.user_id);
      const authorName = comment.is_anonymous
        ? "Anonymous"
        : (commentAuthor?.name ?? "Unknown");
      const authorAvatar = comment.is_anonymous
        ? null
        : (commentAuthor?.avatar ?? null);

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
      isQuestion,
      canReply,
      draftIndicators,
      setCommentTarget,
      courseIdNum,
      threadNumber,
      usersMap,
      parsedXmlMap,
      renderContext,
      commentVotes,
      commentVoteCounts,
      canEditComment,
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
          {isHidden
            ? "This thread has been deleted or made private."
            : "Thread not found, You may be offline"}
        </Text>
      </View>
    );
  }

  const handleThreadEditSuccess = (updated: PostThreadResponseThreadT) => {
    applyThreadEditSuccess(updated);
    setEditThreadOpen(false);
  };

  const author = usersMap.get(t.user_id);
  const mainXml = parsedXmlMap.get("main");

  const listHeader = (
    <View>
      <View className="mb-3 flex-row items-start justify-between">
        <Text className="font-display-bold mr-2 flex-1 text-xl dark:text-slate-100">
          {t.title}
        </Text>
        {t.is_pinned && <PushPinIcon size={18} color="#70069e" />}
        <ThreadFullscreenButton />
      </View>

      <View
        className="mb-3 flex-row items-center gap-x-2"
        style={isWide ? { flexWrap: "wrap", rowGap: 8 } : undefined}
      >
        {!t.is_anonymous && author?.avatar ? (
          <Image
            source={{
              uri: `https://static.${settings?.getString("user.default_region")}.edusercontent.com/avatars/${author.avatar}?s=128&fallback=1`,
            }}
            className="size-8 rounded-full"
          />
        ) : (
          <View className="size-8 items-center justify-center rounded-full bg-gray-400">
            <Text className="text-sm font-semibold text-white">
              {t.is_anonymous
                ? "?"
                : (author?.name?.charAt(0)?.toUpperCase() ?? "?")}
            </Text>
          </View>
        )}

        <Text className="font-display-semibold dark:text-slate-100">
          {t.is_anonymous ? "Anonymous" : (author?.name ?? "Unknown")}
        </Text>
        <View
          className="flex flex-row items-center gap-x-3"
          style={isWide ? { flexWrap: "wrap" } : undefined}
        >
          <Text className="font-display dark:text-slate-100">
            {t.updated_at
              ? `Updated: ${new Date(t.updated_at).toLocaleDateString()}`
              : `Created: ${new Date(t.created_at).toLocaleDateString()}`}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open in browser"
            hitSlop={6}
            onPress={() =>
              Linking.openURL(
                `https://edstem.org/${settings?.getString("user.default_region")}/courses/${courseIdNum}/discussion/${t.id}`,
              )
            }
          >
            <ArrowSquareOutIcon
              size={20}
              color={isDark ? "#c084fc" : "#70069e"}
            />
          </Pressable>
          {canEditThread && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                draftIndicators.hasEditThreadDraft
                  ? "Edit thread (draft saved)"
                  : "Edit thread"
              }
              hitSlop={6}
              onPress={() => setEditThreadOpen(true)}
              className="relative"
            >
              <PencilSimpleIcon
                size={20}
                color={isDark ? "#c084fc" : "#70069e"}
              />
              {draftIndicators.hasEditThreadDraft && (
                <View className="absolute -bottom-0.5 -left-0.5 size-2 rounded-full bg-amber-500" />
              )}
            </Pressable>
          )}
        </View>
      </View>

      {(t.category || t.is_private) && (
        <View className="mb-3 flex-row flex-wrap items-center gap-2">
          {t.category ? (
            <View className="rounded-full bg-blue-100 px-2.5 py-0.5">
              <Text className="text-xs text-blue-700">{t.category}</Text>
            </View>
          ) : null}
          {t.subcategory ? (
            <View className="rounded-full bg-purple-100 px-2.5 py-0.5">
              <Text className="text-xs text-purple-700">{t.subcategory}</Text>
            </View>
          ) : null}
          {t.subsubcategory ? (
            <View className="rounded-full bg-indigo-100 px-2.5 py-0.5">
              <Text className="text-xs text-indigo-700">
                {t.subsubcategory}
              </Text>
            </View>
          ) : null}
          {t.is_private && (
            <View className="flex-row items-center gap-x-1 rounded-full bg-amber-100 px-2.5 py-0.5 dark:bg-amber-950">
              <LockIcon size={11} color="#b45309" weight="bold" />
              <Text className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                Private
              </Text>
            </View>
          )}
        </View>
      )}

      <View className="mb-4 flex-row flex-wrap items-center gap-x-4 gap-y-1">
        <View className="flex-row items-center gap-x-1">
          <EyeIcon size={14} color="#9ca3af" />
          <Text className="text-sm text-gray-500">{t.view_count}</Text>
        </View>
        <AnimatedToggleIcon
          isOn={isVoted}
          onPress={toggleVote}
          IconComponent={HeartIcon}
          onColor="#ef4444"
          offColor="#9ca3af"
          count={voteCount}
        />
        <AnimatedToggleIcon
          isOn={isStarred}
          onPress={toggleStar}
          IconComponent={StarIcon}
          onColor="#f59e0b"
          offColor="#9ca3af"
          count={starCount}
        />
        {t.is_answered && (
          <View className="flex-row items-center gap-x-1">
            <CheckCircleIcon size={14} color="#22c55e" weight="fill" />
            <Text className="text-sm text-green-600">Answered</Text>
          </View>
        )}
        {t.is_endorsed && (
          <View className="flex-row items-center gap-x-1 rounded-full border border-blue-500 bg-blue-500/10 px-2 py-0.5">
            <MedalIcon size={14} color="#3b82f6" weight="fill" />
            <Text className="text-xs font-semibold text-blue-600 dark:text-blue-400">
              Endorsed
            </Text>
          </View>
        )}
      </View>

      <View className="rounded-xl bg-gray-50 p-1 dark:bg-black">
        {mainXml ? (
          <MarkdownContent node={mainXml} context={renderContext} />
        ) : (
          <Text className="font-display text-gray-700 dark:text-slate-200">
            {t.content}
          </Text>
        )}
      </View>

      {(canReply ||
        isThreadLocked ||
        answersCount > 0 ||
        commentsCount > 0) && (
        <View className="my-4 h-px bg-gray-200 dark:bg-neutral-800" />
      )}

      {!canReply && isThreadLocked && (
        <View className="mb-4 flex-row items-center gap-x-2 rounded-xl bg-gray-100 px-3 py-2 dark:bg-neutral-900">
          <LockIcon size={15} color="#6b7280" />
          <Text className="font-display text-xs text-gray-500 dark:text-neutral-400">
            This thread is locked and cannot receive new replies.
          </Text>
        </View>
      )}
    </View>
  );

  return (
    <View className="flex-1 bg-white dark:bg-black">
      <FlatList
        data={feedRows}
        keyExtractor={(item) => item.key}
        renderItem={renderFeedRow}
        ListHeaderComponent={listHeader}
        className="flex-1 bg-white dark:bg-black"
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 16,
          paddingBottom: isWide ? 88 : 32,
        }}
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        windowSize={5}
        updateCellsBatchingPeriod={50}
      />

      {editThreadOpen && (
        <ThreadComposerModal
          visible
          mode="edit"
          courseId={courseIdNum}
          existingThread={t}
          onClose={() => setEditThreadOpen(false)}
          onSuccess={handleThreadEditSuccess}
        />
      )}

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
