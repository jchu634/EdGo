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
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useUniwind } from "uniwind";
import CommentComposerModal, {
  type CommentComposerTarget,
} from "@/src/components/CommentComposerModal";
import MarkdownContent from "@/src/components/MarkdownContent";
import {
  AnimatedToggleIcon,
  type CommentActions,
  type CommentType,
  findCommentById,
  renderComment,
} from "@/src/components/ThreadComments";
import ThreadComposerModal from "@/src/components/ThreadComposerModal";
import ThreadFullscreenButton from "@/src/components/ThreadFullscreenButton";
import { useThreadDrafts } from "@/src/hooks/useDrafts";
import { useMaxThreadNumber } from "@/src/hooks/useMaxThreadNumber";
import { useThreadDetail } from "@/src/hooks/useThreadDetail";
import { useThreadVotes } from "@/src/hooks/useThreadVotes";
import { getDraft } from "@/src/lib/drafts";
import { parseEdXmlToAst } from "@/src/lib/edDocument";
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
  settings,
} from "@/src/lib/storage";
import { useCourseLayout } from "@/src/providers/courseLayoutProvider";
import { useDb } from "@/src/providers/dbProvider";

export default function ThreadPage() {
  const router = useRouter();
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const { isWide } = useCourseLayout();
  const { courseid, thread, openDraft } = useLocalSearchParams();
  const courseIdNum = Number(Array.isArray(courseid) ? courseid[0] : courseid);
  const threadNumber = Number(Array.isArray(thread) ? thread[0] : thread);
  const openDraftKey = Array.isArray(openDraft) ? openDraft[0] : openDraft;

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
  } = useThreadVotes(t, db, isHidden);

  const [editThreadOpen, setEditThreadOpen] = useState(false);
  const [commentTarget, setCommentTarget] =
    useState<CommentComposerTarget | null>(null);
  const consumedDraftParamRef = useRef<string | null>(null);

  const threadDrafts = useThreadDrafts(courseIdNum, t?.id ?? null);

  const course = useMemo(() => getCachedCourse(courseIdNum), [courseIdNum]);
  const courseRole = useMemo(
    () => getCachedCourseRole(courseIdNum),
    [courseIdNum],
  );
  const staff = isStaffRole(courseRole);
  const currentUserId = getCurrentUserId();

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
  }, [t, openDraftKey, usersMap, router]);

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

  const isCourseReadonly =
    Boolean(course?.settings.discussion.readonly) && !staff;
  const isThreadLocked = Boolean(t.is_locked) && !staff;
  const canReply = !isHidden && !isCourseReadonly && !isThreadLocked;
  const canEditThread =
    !isHidden &&
    !isCourseReadonly &&
    (staff || (currentUserId !== null && t.user_id === currentUserId));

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

  const handleThreadEditSuccess = (updated: PostThreadResponseThreadT) => {
    const mergedDetail = applyThreadEditToDetail(t, updated);
    const parsedMain = parseEdXmlToAst(updated.content);
    persistUpdatedThreadDetailCache(
      db,
      courseIdNum,
      threadNumber,
      mergedDetail,
      [{ key: "main", content: updated.content }],
    ).catch((err) => {
      console.warn("[Thread] Failed to persist edited thread cache:", err);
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
    setEditThreadOpen(false);
    reload();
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
      console.warn("[Thread] Failed to persist comment cache:", err);
    });

    if (mutationMode === "create") {
      incrementThreadReplyCountInDb(db, t.id, comment.type === "answer").catch(
        (err) => {
          console.warn("[Thread] Failed to increment local replyCount:", err);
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

  const author = usersMap.get(t.user_id);
  const mainXml = parsedXmlMap.get("main");
  const answers = [
    ...t.answers,
    ...t.comments.filter((c) => c.type === "answer"),
  ];
  const comments = t.comments.filter((c) => c.type === "comment");
  const isQuestion = t.type === "question";

  return (
    <View className="flex-1 bg-white dark:bg-black">
      <ScrollView
        className="flex h-full bg-white dark:bg-black"
        contentContainerStyle={isWide ? { paddingBottom: 88 } : undefined}
      >
        <View className="p-4">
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
                  <Text className="text-xs text-purple-700">
                    {t.subcategory}
                  </Text>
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
              <MarkdownContent
                node={mainXml}
                context={{
                  courseId: courseIdNum,
                  maxThreadNumber,
                }}
              />
            ) : (
              <Text className="font-display text-gray-700 dark:text-slate-200">
                {t.content}
              </Text>
            )}
          </View>

          {(canReply ||
            isThreadLocked ||
            answers.length > 0 ||
            comments.length > 0) && (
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

          {(answers.length > 0 || (isQuestion && canReply)) && (
            <View className="mb-4">
              <View className="mb-2 flex-row items-center justify-between">
                <Text className="font-display-bold text-base text-green-700 dark:text-green-400">
                  Answers ({answers.length})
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
              {answers.map((answer) =>
                renderComment(
                  answer,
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
                ),
              )}
            </View>
          )}

          {(comments.length > 0 || canReply) && (
            <View className="mb-8">
              <View className="mb-2 flex-row items-center justify-between">
                <Text className="font-display-bold text-base text-gray-700 dark:text-slate-300">
                  Comments ({comments.length})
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
              {comments.map((comment) =>
                renderComment(
                  comment,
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
                ),
              )}
            </View>
          )}
        </View>
      </ScrollView>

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
