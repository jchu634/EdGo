import { Pressable, ScrollView, Switch, Text, View } from "react-native";
import {
  buildVisibilityOptions,
  formatVisibilityShortLabel,
  getVisibilityChoice,
  InlineDropdownMenu,
  type InlineDropdownOption,
  InlineDropdownTrigger,
  parseVisibilityChoice,
  renderThreadTypeIcon,
  renderVisibilityIcon,
} from "@/src/components/InlineDropdown";
import type { ThreadPostType } from "@/src/lib/drafts";
import type { NormalizedCategory } from "@/src/lib/schema";
import type { ThreadDetail } from "@/src/lib/thread-detail";

export function normalizeThreadType(raw: string): ThreadPostType {
  if (raw === "question" || raw === "post" || raw === "announcement") {
    return raw;
  }
  return "post";
}

export function formatThreadTypeLabel(type: ThreadPostType): string {
  if (type === "question") return "Question";
  if (type === "announcement") return "Announcement";
  return "Post";
}

export function ThreadEditMetadataBadges({
  existingThread,
  isDark,
}: {
  existingThread: ThreadDetail;
  isDark: boolean;
}) {
  const lockedType = normalizeThreadType(existingThread.type);
  return (
    <View className="flex-row flex-wrap items-center gap-2">
      <View className="flex-row items-center gap-x-1 rounded-full bg-gray-100 px-2.5 py-0.5 dark:bg-neutral-800">
        {renderThreadTypeIcon(lockedType, isDark ? "#cbd5e1" : "#374151", 12)}
        <Text className="font-display-semibold text-xs text-gray-700 dark:text-slate-300">
          {formatThreadTypeLabel(lockedType)}
        </Text>
      </View>
      {existingThread.is_private ? (
        <View className="flex-row items-center gap-x-1 rounded-full bg-amber-100 px-2.5 py-0.5 dark:bg-amber-950">
          {renderVisibilityIcon("private", "#b45309", 11)}
          <Text className="font-display-semibold text-xs text-amber-800 dark:text-amber-300">
            Private
          </Text>
        </View>
      ) : existingThread.is_anonymous ? (
        <View className="flex-row items-center gap-x-1 rounded-full bg-purple-100 px-2.5 py-0.5 dark:bg-purple-950">
          {renderVisibilityIcon(
            "anonymous",
            isDark ? "#e9d5ff" : "#6b21a8",
            11,
          )}
          <Text className="font-display-semibold text-xs text-purple-800 dark:text-purple-200">
            Anonymous
          </Text>
        </View>
      ) : (
        <View className="flex-row items-center gap-x-1 rounded-full bg-gray-100 px-2.5 py-0.5 dark:bg-neutral-800">
          {renderVisibilityIcon("public", isDark ? "#cbd5e1" : "#374151", 11)}
          <Text className="font-display-semibold text-xs text-gray-700 dark:text-slate-300">
            Public
          </Text>
        </View>
      )}
    </View>
  );
}

export function ThreadCategoryCascade({
  categories,
  category,
  subcategory,
  subsubcategory,
  showTemplateButton,
  selectedCategoryName,
  onSelectCategory,
  onSelectSubcategory,
  onSelectSubsubcategory,
  onInsertTemplate,
}: {
  categories: readonly NormalizedCategory[];
  category: string;
  subcategory: string;
  subsubcategory: string;
  showTemplateButton: boolean;
  selectedCategoryName: string | null;
  onSelectCategory: (name: string) => void;
  onSelectSubcategory: (name: string) => void;
  onSelectSubsubcategory: (name: string) => void;
  onInsertTemplate: () => void;
}) {
  if (categories.length === 0) return null;

  const selectedCategoryObj =
    categories.find((c) => c.name === category) ?? null;
  const subcategories = selectedCategoryObj?.subcategories ?? [];
  const selectedSubcategoryObj =
    subcategories.find((c) => c.name === subcategory) ?? null;
  const subsubcategories = selectedSubcategoryObj?.subcategories ?? [];

  return (
    <View className="gap-y-2">
      <Text className="font-display-semibold text-xs tracking-wide text-gray-500 uppercase dark:text-neutral-400">
        Category
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 8 }}
      >
        {categories.map((cat) => {
          const selected = category === cat.name;
          return (
            <Pressable
              key={cat.name}
              onPress={() => onSelectCategory(cat.name)}
              className={`rounded-xl border px-3 py-1.5 ${
                selected
                  ? "border-[#70069e] bg-[#70069e]"
                  : "border-gray-300 bg-gray-100 dark:border-neutral-700 dark:bg-neutral-800"
              }`}
            >
              <Text
                className={`font-display-semibold text-xs ${
                  selected ? "text-white" : "text-gray-800 dark:text-slate-200"
                }`}
              >
                {cat.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {subcategories.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 8 }}
        >
          {subcategories.map((sub) => {
            const selected = subcategory === sub.name;
            return (
              <Pressable
                key={sub.name}
                onPress={() => onSelectSubcategory(selected ? "" : sub.name)}
                className={`rounded-lg border px-2.5 py-1 ${
                  selected
                    ? "border-purple-600 bg-purple-100 dark:bg-purple-950"
                    : "border-gray-200 bg-gray-50 dark:border-neutral-700 dark:bg-neutral-900"
                }`}
              >
                <Text
                  className={`font-display text-xs ${
                    selected
                      ? "text-purple-900 dark:text-purple-200"
                      : "text-gray-700 dark:text-slate-300"
                  }`}
                >
                  {sub.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {subsubcategories.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 8 }}
        >
          {subsubcategories.map((subsub) => {
            const selected = subsubcategory === subsub.name;
            return (
              <Pressable
                key={subsub.name}
                onPress={() =>
                  onSelectSubsubcategory(selected ? "" : subsub.name)
                }
                className={`rounded-lg border px-2.5 py-1 ${
                  selected
                    ? "border-purple-500 bg-purple-50 dark:bg-purple-950/60"
                    : "border-gray-200 bg-gray-50 dark:border-neutral-800 dark:bg-neutral-900"
                }`}
              >
                <Text
                  className={`font-display text-xs ${
                    selected
                      ? "text-purple-800 dark:text-purple-200"
                      : "text-gray-600 dark:text-slate-400"
                  }`}
                >
                  {subsub.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {showTemplateButton && selectedCategoryName && (
        <Pressable
          onPress={onInsertTemplate}
          className="self-start rounded-lg bg-purple-100 px-2.5 py-1 dark:bg-purple-950"
        >
          <Text className="font-display-semibold text-xs text-purple-800 dark:text-purple-200">
            Insert {selectedCategoryName} template
          </Text>
        </Pressable>
      )}
    </View>
  );
}

export function ThreadTypeVisibilityFields({
  threadType,
  isPrivate,
  isAnonymous,
  privateThreadsOnly,
  allowPrivate,
  allowAnonymous,
  staff,
  disabled,
  openDropdown,
  onToggleDropdown,
  onSelectType,
  onSelectVisibility,
}: {
  threadType: ThreadPostType;
  isPrivate: boolean;
  isAnonymous: boolean;
  privateThreadsOnly: boolean;
  allowPrivate: boolean;
  allowAnonymous: boolean;
  staff: boolean;
  disabled: boolean;
  openDropdown: "type" | "visibility" | null;
  onToggleDropdown: (next: "type" | "visibility") => void;
  onSelectType: (type: ThreadPostType) => void;
  onSelectVisibility: (next: {
    isPrivate: boolean;
    isAnonymous: boolean;
  }) => void;
}) {
  const availableTypes: InlineDropdownOption<ThreadPostType>[] = [
    {
      value: "question",
      label: "Question",
      description: "Ask a question that can receive answers.",
      icon: (color) => renderThreadTypeIcon("question", color, 16),
    },
    {
      value: "post",
      label: "Post",
      description: "Share a note or discussion topic.",
      icon: (color) => renderThreadTypeIcon("post", color, 16),
    },
    ...(staff
      ? [
          {
            value: "announcement" as const,
            label: "Announcement",
            description: "Course-wide staff announcement.",
            icon: (color: string) =>
              renderThreadTypeIcon("announcement", color, 16),
          },
        ]
      : []),
  ];

  const visibilityOptions = buildVisibilityOptions({
    allowPrivate: allowPrivate || isPrivate,
    allowAnonymous: allowAnonymous || isAnonymous,
    privateOnly: privateThreadsOnly,
  });
  const currentVisibility = getVisibilityChoice(
    privateThreadsOnly || isPrivate,
    isAnonymous,
  );

  return (
    <View className="gap-y-2">
      <View className="flex-row items-center gap-x-2">
        <InlineDropdownTrigger
          label="Type"
          valueLabel={formatThreadTypeLabel(threadType)}
          open={openDropdown === "type"}
          disabled={disabled}
          onPress={() => onToggleDropdown("type")}
        />
        {visibilityOptions.length > 0 && (
          <InlineDropdownTrigger
            label="Visibility"
            valueLabel={formatVisibilityShortLabel(currentVisibility)}
            open={openDropdown === "visibility"}
            disabled={disabled || visibilityOptions.length <= 1}
            onPress={() => onToggleDropdown("visibility")}
          />
        )}
      </View>

      {openDropdown === "type" && (
        <InlineDropdownMenu
          options={availableTypes}
          selectedValue={threadType}
          disabled={disabled}
          onSelect={onSelectType}
        />
      )}

      {openDropdown === "visibility" && (
        <InlineDropdownMenu
          options={visibilityOptions}
          selectedValue={currentVisibility}
          disabled={disabled}
          onSelect={(choice) => {
            const next = parseVisibilityChoice(choice);
            onSelectVisibility({
              isPrivate: privateThreadsOnly ? true : next.isPrivate,
              isAnonymous: next.isAnonymous,
            });
          }}
        />
      )}
    </View>
  );
}

export function ThreadStaffOptions({
  isPinned,
  isMegathread,
  anonymousComments,
  disabled,
  onChangePinned,
  onChangeMegathread,
  onChangeAnonymousComments,
}: {
  isPinned: boolean;
  isMegathread: boolean;
  anonymousComments: boolean;
  disabled: boolean;
  onChangePinned: (value: boolean) => void;
  onChangeMegathread: (value: boolean) => void;
  onChangeAnonymousComments: (value: boolean) => void;
}) {
  return (
    <View className="gap-y-3 rounded-xl border border-gray-200 bg-gray-50 p-3.5 dark:border-neutral-800 dark:bg-neutral-900">
      <Text className="font-display-semibold text-xs tracking-wide text-gray-500 uppercase dark:text-neutral-400">
        Staff Options
      </Text>

      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-3">
          <Text className="font-display-semibold text-sm text-gray-900 dark:text-slate-100">
            Pin thread
          </Text>
          <Text className="font-display text-xs text-gray-500 dark:text-neutral-400">
            Keep this thread pinned at the top of the course feed.
          </Text>
        </View>
        <Switch
          value={isPinned}
          disabled={disabled}
          onValueChange={onChangePinned}
          trackColor={{ false: "#767577", true: "#a855f7" }}
          thumbColor={isPinned ? "#70069e" : "#f4f3f4"}
        />
      </View>

      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-3">
          <Text className="font-display-semibold text-sm text-gray-900 dark:text-slate-100">
            Megathread
          </Text>
        </View>
        <Switch
          value={isMegathread}
          disabled={disabled}
          onValueChange={onChangeMegathread}
          trackColor={{ false: "#767577", true: "#a855f7" }}
          thumbColor={isMegathread ? "#70069e" : "#f4f3f4"}
        />
      </View>

      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-3">
          <Text className="font-display-semibold text-sm text-gray-900 dark:text-slate-100">
            Allow anonymous comments
          </Text>
        </View>
        <Switch
          value={anonymousComments}
          disabled={disabled}
          onValueChange={onChangeAnonymousComments}
          trackColor={{ false: "#767577", true: "#a855f7" }}
          thumbColor={anonymousComments ? "#70069e" : "#f4f3f4"}
        />
      </View>
    </View>
  );
}
