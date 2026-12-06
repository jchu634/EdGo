import { usePathname, useRouter } from "expo-router";
import { ArrowRightIcon } from "phosphor-react-native";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUniwind } from "uniwind";
import type { ThreadUser } from "@/src/db/schema";
import { useSearchDbQuery } from "@/src/hooks/search/useSearchDbQuery";
import { useSearchSync } from "@/src/hooks/search/useSearchSync";
import { useSearchQuery } from "@/src/lib/courseSearchStore";

const SORT_TYPES = ["relevance", "newest", "oldest"] as const;

export interface SearchModalProps {
  courseId: number;
  onClose: () => void;
}

export default function SearchModal({ courseId, onClose }: SearchModalProps) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const {
    searchQuery: contextQuery,
    searchCourseId: contextCourseId,
    searchSort: contextSort,
    setSearchQuery: setContextQuery,
  } = useSearchQuery();
  const [query, setQuery] = useState(
    contextCourseId === courseId ? (contextQuery ?? "") : "",
  );
  const [sort, setSort] = useState(contextSort ?? "relevance");

  const searchSyncParams = useMemo(
    () => (query.trim().length > 0 ? { query, sort } : null),
    [query, sort],
  );
  const { isSearching: isSearchingApi } = useSearchSync(
    courseId,
    searchSyncParams,
  );
  const { searchResults: results } = useSearchDbQuery(
    courseId,
    query,
    sort,
    true,
  );

  function handlePressThread(thread: ThreadUser) {
    onClose();
    router.push(`/courses/${courseId}/${thread.number}`);
  }

  function handlePersistSearch() {
    const trimmed = query.trim();
    if (trimmed) {
      setContextQuery(courseId, trimmed, sort);
      onClose();
      const coursePath = `/courses/${courseId}` as const;
      if (pathname !== coursePath) {
        router.push(coursePath);
      }
      return;
    }
    onClose();
  }

  function renderThread({ item }: { item: ThreadUser }) {
    const isRead = item.isSeen;
    return (
      <Pressable
        onPress={() => handlePressThread(item)}
        className={
          isRead
            ? "border-b border-neutral-100 bg-neutral-100/70 px-4 py-3 active:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:active:bg-neutral-800"
            : "border-b border-neutral-100 bg-white px-4 py-3 active:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-800/50 dark:active:bg-neutral-800"
        }
      >
        <Text
          className={
            isRead
              ? "font-display text-sm text-neutral-600 dark:text-neutral-400"
              : "font-display-bold text-sm text-neutral-900 dark:text-slate-100"
          }
          numberOfLines={1}
        >
          {item.title}
        </Text>
        <Text className="font-mono text-xs text-neutral-500 dark:text-neutral-400">
          #{item.number}
        </Text>
      </Pressable>
    );
  }

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1 justify-end bg-black/50"
      >
        <Pressable
          accessible={false}
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View
          className="w-full rounded-t-2xl border-t border-neutral-200 bg-white pt-2 dark:border-neutral-800 dark:bg-neutral-900"
          style={{
            maxHeight: "85%",
            paddingBottom: insets.bottom,
          }}
        >
          {/* Drag handle */}
          <View className="mb-2.5 h-1 w-10 self-center rounded-full bg-neutral-300 dark:bg-neutral-700" />

          {/* Search input */}
          <View className="flex-row items-center gap-x-2 px-4 pb-2.5">
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search threads..."
              placeholderTextColor={isDark ? "#737373" : "#9ca3af"}
              className="font-display flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
              autoFocus
              returnKeyType="search"
              clearButtonMode="while-editing"
              onSubmitEditing={handlePersistSearch}
            />
            {isSearchingApi ? (
              <ActivityIndicator
                size="small"
                color={isDark ? "#c084fc" : "#70069e"}
              />
            ) : query.trim().length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Submit search"
                onPress={handlePersistSearch}
                className="size-10 items-center justify-center rounded-xl bg-[#70069e] active:bg-purple-900"
              >
                <ArrowRightIcon size={18} color="#ffffff" weight="bold" />
              </Pressable>
            ) : null}
          </View>

          <View className="flex-row items-center gap-x-2 border-b border-neutral-100 px-4 pb-3 dark:border-neutral-800">
            <Text className="font-display-semibold text-xs uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
              Sort By
            </Text>
            {SORT_TYPES.map((s) => {
              const selected = sort === s;
              return (
                <Pressable
                  key={s}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  className={`rounded-lg px-2.5 py-1 ${
                    selected
                      ? "bg-[#70069e]"
                      : "border border-neutral-200 bg-neutral-100 active:bg-neutral-200 dark:border-neutral-700 dark:bg-neutral-800 dark:active:bg-neutral-700"
                  }`}
                  onPress={() => {
                    setSort(s);
                  }}
                >
                  <Text
                    className={`font-display-semibold text-xs leading-4 ${
                      selected
                        ? "text-white"
                        : "text-neutral-700 dark:text-neutral-300"
                    }`}
                    style={{ includeFontPadding: false }}
                  >
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Results list */}
          {results.length > 0 ? (
            <FlatList
              data={results}
              keyExtractor={(item) => item.id.toString()}
              renderItem={renderThread}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 24 }}
            />
          ) : (
            <View className="items-center py-8">
              <Text className="font-display text-sm text-neutral-400 dark:text-neutral-500">
                {query.trim().length > 0
                  ? isSearchingApi
                    ? "Searching..."
                    : "No matching threads found"
                  : "Start typing to search threads"}
              </Text>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
