import { ChatsIcon, EyeIcon, HeartIcon } from "phosphor-react-native";
import { Pressable, Text, View } from "react-native";
import { useUniwind } from "uniwind";

export interface RecentThreadCardProps {
  title: string;
  courseCode?: string;
  colour: string;
  replyCount: number;
  viewCount: number;
  voteCount: number;
  largerCards: boolean;
  isSeen?: boolean;
  onPress?: () => void;
}

export default function RecentThreadCard({
  title,
  courseCode,
  colour,
  replyCount,
  viewCount,
  voteCount,
  largerCards,
  isSeen = false,
  onPress,
}: RecentThreadCardProps) {
  const { theme } = useUniwind();
  const isRead = isSeen;
  const iconColor = isRead
    ? theme === "dark"
      ? "#a3a3a3"
      : "#4b5563"
    : theme === "dark"
      ? "#e2e8f0"
      : "#111827";
  const spacingClass = largerCards ? "mb-3" : "mb-2";
  const surfaceClass = isRead
    ? "bg-slate-200 dark:bg-neutral-800"
    : "bg-white dark:bg-[#333333]";
  const metaTextClass = isRead
    ? "font-display pl-2 text-gray-600 dark:text-neutral-400"
    : "font-display pl-2 text-gray-800 dark:text-slate-100";

  return (
    <Pressable
      className={`mx-1.5 ${spacingClass} flex-row overflow-hidden rounded-l-sm rounded-r-2xl ${surfaceClass}`}
      onPress={onPress}
      disabled={!onPress}
    >
      <View className="w-2.5 shrink-0" style={{ backgroundColor: colour }} />
      <View
        className={
          largerCards
            ? "min-w-0 flex-1 p-4 pl-3"
            : "min-w-0 flex-1 px-3 py-2 pl-2.5"
        }
      >
        <Text
          className={
            isRead
              ? "font-display-medium text-gray-700 dark:text-neutral-300"
              : "font-display-bold text-black dark:text-slate-100"
          }
          numberOfLines={1}
        >
          {title}
        </Text>
        <View className="flex-row items-center justify-between gap-x-2">
          <Text
            className={
              isRead
                ? "font-display min-w-0 flex-1 text-xs text-gray-600 dark:text-neutral-400"
                : "font-display min-w-0 flex-1 text-xs text-gray-700 dark:text-slate-200"
            }
            numberOfLines={1}
          >
            {courseCode}
          </Text>
          <View className="shrink-0 flex-row">
            {replyCount !== 0 && (
              <View className="flex min-w-10 flex-row items-center">
                <Text className={metaTextClass}>{replyCount}</Text>
                <ChatsIcon size={14} color={iconColor} />
              </View>
            )}
            <View className="flex min-w-10 flex-row items-center">
              <Text className={metaTextClass}>{viewCount}</Text>
              <EyeIcon size={14} color={iconColor} />
            </View>
            <View className="flex min-w-10 flex-row items-center">
              <Text className={metaTextClass}>{voteCount}</Text>
              <HeartIcon size={14} color={iconColor} />
            </View>
          </View>
        </View>
      </View>
    </Pressable>
  );
}
