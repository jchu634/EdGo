import type { Schema } from "effect";
import * as Haptics from "expo-haptics";
import { Link } from "expo-router";
import {
  ArrowBendUpLeftIcon,
  HeartIcon,
  LockIcon,
  MedalIcon,
  PencilSimpleIcon,
} from "phosphor-react-native";
import { memo, type ReactNode } from "react";
import { Image, Pressable, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from "react-native-reanimated";
import MarkdownContent from "@/src/components/MarkdownContent";
import type { RenderXmlContext, XmlNode } from "@/src/lib/document/xmlAst";
import type { EdComment as CommentSchema } from "@/src/lib/schema";
import { settings } from "@/src/lib/storage";

export type CommentType = Schema.Schema.Type<typeof CommentSchema>;

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export const MAX_DEPTH = 5;

// Matches the original nested layout: ml-3 (12px) + pl-4 (16px) = 28px per depth level.
const INDENT_STEP_PX = 28;
const CONNECTOR_OFFSET_PX = 12;

export function AnimatedToggleIcon({
  isOn,
  onPress,
  IconComponent,
  onColor,
  offColor,
  count,
  size = 18,
}: {
  isOn: boolean;
  onPress: () => void;
  IconComponent: typeof HeartIcon;
  onColor: string;
  offColor: string;
  count: number;
  size?: number;
}) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePress = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    scale.set(withSequence(withSpring(1.35), withSpring(1)));
    onPress();
  };

  return (
    <View className="flex-row items-center gap-x-1">
      <AnimatedPressable onPress={handlePress} style={animatedStyle}>
        <IconComponent
          size={size}
          color={isOn ? onColor : offColor}
          weight={isOn ? "fill" : "regular"}
        />
      </AnimatedPressable>
      <Text className="text-xs text-gray-500">{count}</Text>
    </View>
  );
}

export function findCommentById(
  comments: readonly CommentType[],
  id: number,
): CommentType | null {
  for (const c of comments) {
    if (c.id === id) return c;
    const found = findCommentById(c.comments, id);
    if (found) return found;
  }
  return null;
}

export type FlattenedCommentRow =
  | {
      readonly kind: "comment";
      readonly key: string;
      readonly comment: CommentType;
      readonly depth: number;
      /**
       * For each ancestor level 1..(depth - 1), whether that ancestor has
       * subsequent sibling replies below this row (needs a continuous vertical bar).
       */
      readonly ancestorHasMore: readonly boolean[];
      readonly isLastSibling: boolean;
      readonly isLastInRootSubtree: boolean;
    }
  | {
      readonly kind: "continue";
      readonly key: string;
      readonly parentCommentId: number;
      readonly depth: number;
      readonly ancestorHasMore: readonly boolean[];
      readonly isLastInRootSubtree: boolean;
    };

/**
 * Flattens a recursive comment tree into virtualizable list rows while
 * respecting MAX_DEPTH truncation and preserving exact ancestor guide lines.
 */
export function flattenCommentTree(
  comments: readonly CommentType[],
  maxDepth: number = MAX_DEPTH,
): FlattenedCommentRow[] {
  const result: FlattenedCommentRow[] = [];

  for (const root of comments) {
    const subtree: FlattenedCommentRow[] = [];

    const visit = (
      comment: CommentType,
      depth: number,
      ancestorHasMore: readonly boolean[],
      isLastSibling: boolean,
    ) => {
      subtree.push({
        kind: "comment",
        key: `comment-${comment.id}`,
        comment,
        depth,
        ancestorHasMore,
        isLastSibling,
        isLastInRootSubtree: false,
      });

      const replies = comment.comments;
      if (replies.length === 0) return;

      const childAncestorHasMore =
        depth === 0 ? [] : [...ancestorHasMore, !isLastSibling];

      if (depth >= maxDepth) {
        subtree.push({
          kind: "continue",
          key: `continue-${comment.id}`,
          parentCommentId: comment.id,
          depth: depth + 1,
          ancestorHasMore: childAncestorHasMore,
          isLastInRootSubtree: false,
        });
        return;
      }

      for (let i = 0; i < replies.length; i++) {
        visit(
          replies[i],
          depth + 1,
          childAncestorHasMore,
          i === replies.length - 1,
        );
      }
    };

    visit(root, 0, [], true);

    if (subtree.length > 0) {
      const lastIndex = subtree.length - 1;
      subtree[lastIndex] = {
        ...subtree[lastIndex],
        isLastInRootSubtree: true,
      };
      result.push(...subtree);
    }
  }

  return result;
}

function renderAncestorLines(ancestorHasMore: readonly boolean[]): ReactNode[] {
  const lines: ReactNode[] = [];
  for (let level = 0; level < ancestorHasMore.length; level++) {
    if (!ancestorHasMore[level]) continue;
    lines.push(
      <View
        key={`ancestor-line-${level}`}
        pointerEvents="none"
        className="absolute top-0 bottom-0 w-0.5 bg-gray-300 dark:bg-gray-600"
        style={{ left: level * INDENT_STEP_PX + CONNECTOR_OFFSET_PX }}
      />,
    );
  }
  return lines;
}

export interface CommentItemProps {
  comment: CommentType;
  authorName: string;
  authorAvatar: string | null;
  parsedXml: XmlNode | undefined;
  renderContext: RenderXmlContext;
  depth: number;
  ancestorHasMore: readonly boolean[];
  isLastSibling: boolean;
  isLastInRootSubtree: boolean;
  isVoted: boolean;
  voteCount: number;
  canReply: boolean;
  canEdit: boolean;
  hasReplyDraft: boolean;
  hasEditDraft: boolean;
  onVoteToggle: (commentId: number, currentVoted: boolean) => void;
  onReply?: (comment: CommentType, authorName: string) => void;
  onEdit?: (comment: CommentType) => void;
}

function CommentItemImpl({
  comment,
  authorName,
  authorAvatar,
  parsedXml,
  renderContext,
  depth,
  ancestorHasMore,
  isLastSibling,
  isLastInRootSubtree,
  isVoted,
  voteCount,
  canReply,
  canEdit,
  hasReplyDraft,
  hasEditDraft,
  onVoteToggle,
  onReply,
  onEdit,
}: CommentItemProps) {
  const canReplyThis = Boolean(canReply && onReply);
  const canEditThis = Boolean(canEdit && onEdit);
  const connectorLeft =
    depth > 0 ? (depth - 1) * INDENT_STEP_PX + CONNECTOR_OFFSET_PX : 0;

  return (
    <View
      className={isLastInRootSubtree ? "relative mb-3" : "relative"}
      style={
        depth > 0
          ? { paddingLeft: depth * INDENT_STEP_PX, paddingTop: 8 }
          : undefined
      }
    >
      {depth > 0 && renderAncestorLines(ancestorHasMore)}
      {depth > 0 && !isLastSibling && (
        <View
          pointerEvents="none"
          className="absolute top-0 bottom-0 w-0.5 bg-gray-300 dark:bg-gray-600"
          style={{ left: connectorLeft }}
        />
      )}
      {depth > 0 && (
        <View
          pointerEvents="none"
          className="absolute top-0 h-7 w-4 rounded-bl-xl border-b-2 border-l-2 border-gray-300 dark:border-gray-600"
          style={{ left: connectorLeft }}
        />
      )}

      <View
        className={`rounded-xl bg-gray-100 p-3 dark:bg-gray-800 ${
          depth > 0 ? "border-l-2 border-gray-300 dark:border-gray-600" : ""
        }`}
      >
        <View className="mb-2 flex-row items-center gap-x-2">
          {!comment.is_anonymous && authorAvatar ? (
            <Image
              source={{
                uri: `https://static.${settings?.getString("user.default_region")}.edusercontent.com/avatars/${authorAvatar}?s=128&fallback=1`,
              }}
              className="size-6 rounded-full"
            />
          ) : (
            <View className="size-6 items-center justify-center rounded-full bg-gray-400">
              <Text className="text-xs font-semibold text-white">
                {comment.is_anonymous
                  ? "?"
                  : (authorName.charAt(0)?.toUpperCase() ?? "?")}
              </Text>
            </View>
          )}
          <Text className="font-display-semibold text-sm dark:text-slate-100">
            {authorName}{" "}
          </Text>
          {comment.is_endorsed && (
            <View className="flex-row items-center gap-x-1 rounded-full border border-blue-500 bg-blue-500/10 px-2 py-0.5">
              <MedalIcon size={14} color="#3b82f6" weight="fill" />
              <Text className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                Endorsed
              </Text>
            </View>
          )}
          {comment.is_private && (
            <View className="flex-row items-center gap-x-1 rounded-full bg-amber-500/15 px-2 py-0.5">
              <LockIcon size={11} color="#d97706" weight="bold" />
              <Text className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                Private
              </Text>
            </View>
          )}
        </View>

        {parsedXml ? (
          <View className="mb-2">
            <MarkdownContent node={parsedXml} context={renderContext} />
          </View>
        ) : (
          <Text className="font-display mb-2 text-sm text-gray-700 dark:text-gray-300">
            {comment.content}
          </Text>
        )}

        <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
          <AnimatedToggleIcon
            isOn={isVoted}
            onPress={() => onVoteToggle(comment.id, isVoted)}
            IconComponent={HeartIcon}
            onColor="#ef4444"
            offColor="#9ca3af"
            count={voteCount}
            size={16}
          />
          <Text className="text-xs text-gray-400">
            {new Date(comment.created_at).toLocaleDateString()}
            {comment.updated_at && comment.updated_at !== comment.created_at
              ? " (edited)"
              : ""}
          </Text>
          {canReplyThis && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Reply to ${authorName}`}
              hitSlop={6}
              onPress={() => onReply?.(comment, authorName)}
              className="flex-row items-center gap-x-1 rounded-md px-1.5 py-0.5 active:bg-gray-200 dark:active:bg-gray-700"
            >
              <ArrowBendUpLeftIcon
                size={13}
                color={hasReplyDraft ? "#70069e" : "#6b7280"}
              />
              <Text
                className={`font-display-semibold text-xs ${
                  hasReplyDraft
                    ? "text-[#70069e] dark:text-purple-400"
                    : "text-gray-500 dark:text-gray-400"
                }`}
              >
                Reply
              </Text>
            </Pressable>
          )}
          {canEditThis && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Edit comment"
              hitSlop={6}
              onPress={() => onEdit?.(comment)}
              className="flex-row items-center gap-x-1 rounded-md px-1.5 py-0.5 active:bg-gray-200 dark:active:bg-gray-700"
            >
              <PencilSimpleIcon
                size={13}
                color={hasEditDraft ? "#70069e" : "#6b7280"}
              />
              <Text
                className={`font-display-semibold text-xs ${
                  hasEditDraft
                    ? "text-[#70069e] dark:text-purple-400"
                    : "text-gray-500 dark:text-gray-400"
                }`}
              >
                Edit
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

export const CommentItem = memo(CommentItemImpl);

export interface ContinueThreadRowProps {
  courseId: number;
  threadNumber: number;
  parentCommentId: number;
  depth: number;
  ancestorHasMore: readonly boolean[];
  isLastInRootSubtree: boolean;
}

function ContinueThreadRowImpl({
  courseId,
  threadNumber,
  parentCommentId,
  depth,
  ancestorHasMore,
  isLastInRootSubtree,
}: ContinueThreadRowProps) {
  const connectorLeft =
    depth > 0 ? (depth - 1) * INDENT_STEP_PX + CONNECTOR_OFFSET_PX : 0;

  return (
    <View
      className={
        isLastInRootSubtree
          ? "relative mb-3 flex-row items-center"
          : "relative flex-row items-center"
      }
      style={{ paddingLeft: depth * INDENT_STEP_PX, paddingTop: 8 }}
    >
      {renderAncestorLines(ancestorHasMore)}
      <View
        pointerEvents="none"
        className="absolute top-0 h-5 w-4 rounded-bl-xl border-b-2 border-l-2 border-gray-300 dark:border-gray-600"
        style={{ left: connectorLeft }}
      />
      <Link
        href={`/courses/${courseId}/${threadNumber}/${parentCommentId}`}
        asChild
      >
        <Pressable className="rounded-lg bg-gray-100 px-3 py-1.5 dark:bg-gray-800">
          <Text className="font-display-semibold text-sm text-blue-500 dark:text-blue-400">
            Continue thread →
          </Text>
        </Pressable>
      </Link>
    </View>
  );
}

export const ContinueThreadRow = memo(ContinueThreadRowImpl);
