import {
  ArticleIcon,
  CaretDownIcon,
  CaretUpIcon,
  ChatCircleIcon,
  CheckIcon,
  DetectiveIcon,
  GlobeSimpleIcon,
  LightbulbIcon,
  LockIcon,
  MegaphoneIcon,
  QuestionIcon,
} from "phosphor-react-native";
import type React from "react";
import { Pressable, Text, View } from "react-native";
import { useUniwind } from "uniwind";
import type { CommentPostType, ThreadPostType } from "@/src/lib/drafts";

export type VisibilityChoice = "public" | "anonymous" | "private";

export function getVisibilityChoice(
  isPrivate: boolean,
  isAnonymous: boolean,
): VisibilityChoice {
  if (isPrivate) return "private";
  if (isAnonymous) return "anonymous";
  return "public";
}

export function formatVisibilityShortLabel(choice: VisibilityChoice): string {
  switch (choice) {
    case "private":
      return "Private";
    case "anonymous":
      return "Anonymous";
    default:
      return "Public";
  }
}

export function renderVisibilityIcon(
  choice: VisibilityChoice,
  color: string,
  size = 14,
): React.ReactNode {
  switch (choice) {
    case "private":
      return <LockIcon size={size} color={color} weight="bold" />;
    case "anonymous":
      return <DetectiveIcon size={size} color={color} weight="bold" />;
    default:
      return <GlobeSimpleIcon size={size} color={color} weight="bold" />;
  }
}

export function renderThreadTypeIcon(
  type: ThreadPostType,
  color: string,
  size = 14,
): React.ReactNode {
  switch (type) {
    case "question":
      return <QuestionIcon size={size} color={color} weight="bold" />;
    case "announcement":
      return <MegaphoneIcon size={size} color={color} weight="bold" />;
    default:
      return <ArticleIcon size={size} color={color} weight="bold" />;
  }
}

export function renderCommentTypeIcon(
  type: CommentPostType,
  color: string,
  size = 14,
): React.ReactNode {
  if (type === "answer") {
    return <LightbulbIcon size={size} color={color} weight="bold" />;
  }
  return <ChatCircleIcon size={size} color={color} weight="bold" />;
}

export function buildVisibilityOptions(opts: {
  allowPrivate: boolean;
  allowAnonymous: boolean;
  privateOnly?: boolean;
}): InlineDropdownOption<VisibilityChoice>[] {
  const { allowPrivate, allowAnonymous, privateOnly = false } = opts;
  const list: InlineDropdownOption<VisibilityChoice>[] = [];

  if (!privateOnly) {
    list.push({
      value: "public",
      label: "Public",
      description: "Visible to everyone in this course.",
      icon: (color) => renderVisibilityIcon("public", color, 16),
    });
    if (allowAnonymous) {
      list.push({
        value: "anonymous",
        label: "Anonymous",
        description:
          "Hide your name from classmates (staff can still see you).",
        icon: (color) => renderVisibilityIcon("anonymous", color, 16),
      });
    }
  }

  if (allowPrivate || privateOnly) {
    list.push({
      value: "private",
      label: "Private",
      description: privateOnly
        ? "This course requires all threads to be private."
        : "Only visible to you and course staff.",
      icon: (color) => renderVisibilityIcon("private", color, 16),
    });
  }

  return list;
}

export function parseVisibilityChoice(choice: VisibilityChoice): {
  isPrivate: boolean;
  isAnonymous: boolean;
} {
  return {
    isPrivate: choice === "private",
    isAnonymous: choice === "anonymous",
  };
}

export interface InlineDropdownOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  icon?: (color: string) => React.ReactNode;
}

export interface InlineDropdownTriggerProps {
  label: string;
  valueLabel: string;
  open: boolean;
  onPress: () => void;
  disabled?: boolean;
  leadingIcon?: React.ReactNode;
}

export function InlineDropdownTrigger({
  label,
  valueLabel,
  open,
  onPress,
  disabled = false,
  leadingIcon,
}: InlineDropdownTriggerProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const caretColor = isDark ? "#cbd5e1" : "#4b5563";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${valueLabel}`}
      accessibilityState={{ expanded: open, disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`flex-1 flex-row items-center justify-between rounded-xl border px-3 py-2 ${
        open
          ? "border-[#70069e] bg-purple-50/70 dark:border-purple-400 dark:bg-purple-950/40"
          : "border-gray-300 bg-gray-50 active:bg-gray-100 dark:border-neutral-700 dark:bg-neutral-900 dark:active:bg-neutral-800"
      } ${disabled ? "opacity-60" : ""}`}
    >
      <View className="min-w-0 flex-1 flex-row items-center gap-x-1.5 pr-1">
        <Text className="font-display text-xs text-gray-500 dark:text-neutral-400">
          {label}
        </Text>
        {leadingIcon}
        <Text
          numberOfLines={1}
          className="font-display-semibold shrink text-xs text-gray-900 dark:text-slate-100"
        >
          {valueLabel}
        </Text>
      </View>
      {open ? (
        <CaretUpIcon size={14} color={caretColor} weight="bold" />
      ) : (
        <CaretDownIcon size={14} color={caretColor} weight="bold" />
      )}
    </Pressable>
  );
}

export interface InlineDropdownMenuProps<T extends string> {
  options: readonly InlineDropdownOption<T>[];
  selectedValue: T;
  onSelect: (value: T) => void;
  disabled?: boolean;
}

export function InlineDropdownMenu<T extends string>({
  options,
  selectedValue,
  onSelect,
  disabled = false,
}: InlineDropdownMenuProps<T>) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const activeColor = isDark ? "#c084fc" : "#70069e";
  const mutedIconColor = isDark ? "#cbd5e1" : "#4b5563";

  return (
    <View className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
      {options.map((opt, idx) => {
        const selected = opt.value === selectedValue;
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            disabled={disabled}
            onPress={() => onSelect(opt.value)}
            className={`flex-row items-center justify-between px-3 py-2.5 ${
              idx > 0 ? "border-t border-gray-100 dark:border-neutral-800" : ""
            } ${
              selected
                ? "bg-purple-50 dark:bg-purple-950/40"
                : "active:bg-gray-50 dark:active:bg-neutral-800"
            }`}
          >
            <View className="flex-1 flex-row items-center gap-x-2.5 pr-2">
              {opt.icon && (
                <View className="shrink-0">
                  {opt.icon(selected ? activeColor : mutedIconColor)}
                </View>
              )}
              <View className="min-w-0 flex-1">
                <Text
                  className={`font-display-semibold text-sm ${
                    selected
                      ? "text-[#70069e] dark:text-purple-300"
                      : "text-gray-900 dark:text-slate-100"
                  }`}
                >
                  {opt.label}
                </Text>
                {opt.description ? (
                  <Text className="font-display text-xs text-gray-500 dark:text-neutral-400">
                    {opt.description}
                  </Text>
                ) : null}
              </View>
            </View>
            {selected && (
              <CheckIcon size={16} color={activeColor} weight="bold" />
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
