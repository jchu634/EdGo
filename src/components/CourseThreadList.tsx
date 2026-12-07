import Ionicons from "@expo/vector-icons/Ionicons";
import { Effect, Fiber, type Schema } from "effect";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  CaretRightIcon,
  ChatsIcon,
  CheckIcon,
  EyeIcon,
  FileTextIcon,
  HeartIcon,
  NotePencilIcon,
  PushPinIcon,
  StarIcon,
} from "phosphor-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { useMMKVBoolean } from "react-native-mmkv";
import { useUniwind } from "uniwind";
import DraftsModal from "@/src/components/DraftsModal";
import ThreadComposerModal from "@/src/components/ThreadComposerModal";
import type { ThreadUser } from "@/src/db/schema";
import { useSearchDbQuery } from "@/src/hooks/search/useSearchDbQuery";
import { useSearchSync } from "@/src/hooks/search/useSearchSync";
import { useThreadsDbQuery } from "@/src/hooks/threads/useThreadsDbQuery";
import { useThreadsSync } from "@/src/hooks/threads/useThreadsSync";
import { useCourseDrafts } from "@/src/hooks/useDrafts";
import { useSearchQuery } from "@/src/lib/courseSearchStore";
import { type CourseT, refreshUserAndCourses } from "@/src/lib/courses";
import { type Draft, getDraft, type NewThreadDraft } from "@/src/lib/drafts";
import { useAppRuntime } from "@/src/lib/effect/runtime";
import type { PostThreadResponseThreadT } from "@/src/lib/mutations";
import type { CourseCategory, CourseRoleName } from "@/src/lib/schema";
import {
  getCachedCourse,
  getCachedCourseRole,
  isStaffRole,
  settings,
} from "@/src/lib/storage";
import { useCourseLayout } from "@/src/providers/courseLayoutProvider";

const categoryColours = [
  "0d74da",
  "249a14",
  "e19e22",
  "b82a2a",
  "6732d0",
  "0369a1",
  "991471",
  "609a53",
];

const getCategoryColourMap = (
  categories: readonly Schema.Schema.Type<typeof CourseCategory>[] | null,
): Map<string, string> => {
  const map = new Map<string, string>();
  if (!categories) return map;
  categories.forEach((cat, index) => {
    map.set(cat.name, `#${categoryColours[index % categoryColours.length]}`);
  });
  return map;
};

export default function CourseThreadList({
  courseId: courseIdNum,
  sidebar = false,
}: {
  courseId: number;
  sidebar?: boolean;
}) {
  const runtime = useAppRuntime();
  const { theme } = useUniwind();
  const [largerCards = false] = useMMKVBoolean(
    "ui.larger_cards",
    settings ?? undefined,
  );
  const router = useRouter();
  const { openDraft } = useLocalSearchParams();
  const openDraftKey = Array.isArray(openDraft) ? openDraft[0] : openDraft;
  const consumedDraftParamRef = useRef<string | null>(null);
  const {
    categories,
    setCategory,
    selectedThread,
    searchRequest,
    isSearchOpen,
    closeSidebarSearch,
    scrollOffsets,
  } = useCourseLayout();
  const currentCategory = categories[courseIdNum];
  const [initialOffset] = useState(
    () => scrollOffsets.current.get(String(courseIdNum)) ?? 0,
  );
  const searchInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const previousSearchRequest = useRef(searchRequest);
  useEffect(() => {
    if (sidebar && searchRequest !== previousSearchRequest.current) {
      searchInput.current?.focus();
    }
    previousSearchRequest.current = searchRequest;
  }, [sidebar, searchRequest]);
  const cachedCourse = getCachedCourse(courseIdNum);
  const cachedRole = getCachedCourseRole(courseIdNum);
  const [hydratedCourse, setHydratedCourse] = useState<{
    courseId: number;
    course: CourseT | null;
    role: CourseRoleName | null;
  } | null>(null);

  const course =
    cachedCourse ??
    (hydratedCourse?.courseId === courseIdNum ? hydratedCourse.course : null);
  const courseRole =
    cachedRole ??
    (hydratedCourse?.courseId === courseIdNum ? hydratedCourse.role : null);
  const courseCategories = course?.settings.discussion.categories ?? null;

  useEffect(() => {
    if (cachedCourse !== null) return;
    const fiber = runtime.runFork(
      refreshUserAndCourses().pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            setHydratedCourse({
              courseId: courseIdNum,
              course: getCachedCourse(courseIdNum),
              role: getCachedCourseRole(courseIdNum),
            });
          }),
        ),
        Effect.catch(() => Effect.void),
      ),
    );
    return () => {
      Effect.runFork(Fiber.interrupt(fiber));
    };
  }, [cachedCourse, courseIdNum, runtime]);
  const isCourseReadonly =
    Boolean(course?.settings.discussion.readonly) && !isStaffRole(courseRole);

  const courseDrafts = useCourseDrafts(courseIdNum);
  const [composerOpen, setComposerOpen] = useState(false);
  const [activeNewThreadDraft, setActiveNewThreadDraft] =
    useState<NewThreadDraft | null>(null);
  const [draftsModalOpen, setDraftsModalOpen] = useState(false);

  // Auto-open new-thread draft when navigated from a failed-submission notification
  useEffect(() => {
    if (!openDraftKey || consumedDraftParamRef.current === openDraftKey) return;
    const draft = getDraft(openDraftKey);
    if (!draft || draft.courseId !== courseIdNum) return;
    if (draft.kind === "new-thread") {
      consumedDraftParamRef.current = openDraftKey;
      setActiveNewThreadDraft(draft);
      setComposerOpen(true);
      router.setParams({ openDraft: undefined });
    }
  }, [openDraftKey, courseIdNum, router]);

  const categoryColourMap = useMemo(
    () => getCategoryColourMap(courseCategories),
    [courseCategories],
  );

  const { pinnedThreads, regularThreads } = useThreadsDbQuery(
    courseIdNum,
    currentCategory,
  );

  const { loading, refreshing, fetchMore, refresh } = useThreadsSync(
    courseIdNum,
    currentCategory,
  );

  const {
    searchQuery,
    searchCourseId,
    searchSort,
    clearSearch,
    setSearchQuery,
  } = useSearchQuery();
  const isSearchMode =
    searchQuery !== null &&
    searchQuery.trim().length > 0 &&
    searchCourseId === courseIdNum;
  const { searchResults } = useSearchDbQuery(
    courseIdNum,
    isSearchMode ? searchQuery : "",
    searchSort,
    isSearchMode,
  );
  const { isSearching } = useSearchSync(
    courseIdNum,
    isSearchMode ? { query: searchQuery, sort: searchSort } : null,
  );

  const navigateToThread = useCallback(
    (threadNumber: number, openDraftKey?: string) => {
      const targetUrl = openDraftKey
        ? (`/courses/${courseIdNum}/${threadNumber}?openDraft=${encodeURIComponent(openDraftKey)}` as const)
        : (`/courses/${courseIdNum}/${threadNumber}` as const);
      if (sidebar && selectedThread !== undefined) {
        if (selectedThread !== threadNumber || openDraftKey) {
          router.replace(targetUrl);
        }
      } else {
        router.navigate(targetUrl);
      }
    },
    [router, courseIdNum, sidebar, selectedThread],
  );

  const handleOpenNewThread = useCallback(() => {
    setActiveNewThreadDraft(null);
    setComposerOpen(true);
  }, []);

  const handleSelectDraft = useCallback(
    (draft: Draft) => {
      setDraftsModalOpen(false);
      if (draft.kind === "new-thread") {
        setActiveNewThreadDraft(draft);
        setComposerOpen(true);
      } else {
        navigateToThread(draft.threadNumber, draft.key);
      }
    },
    [navigateToThread],
  );

  const handleThreadCreated = useCallback(
    (created: PostThreadResponseThreadT) => {
      setComposerOpen(false);
      setActiveNewThreadDraft(null);
      navigateToThread(created.number);
    },
    [navigateToThread],
  );

  const renderPinnedThreadItem = useCallback(
    ({ item }: { item: ThreadUser }) => {
      const colour = categoryColourMap.get(item.category);
      const isRead = item.isSeen;
      const cardClass = (
        isRead
          ? "mx-2 w-56 flex-row overflow-hidden rounded-l-sm rounded-r-2xl bg-gray-300 dark:bg-neutral-800"
          : "mx-2 w-56 flex-row overflow-hidden rounded-l-sm rounded-r-2xl bg-gray-100 dark:bg-[#333333]"
      ).concat(item.isHidden ? " opacity-60" : "");
      const iconColor = isRead
        ? theme === "dark"
          ? "#a3a3a3"
          : "#4b5563"
        : theme === "dark"
          ? "#e2e8f0"
          : "#111827";
      return (
        <Pressable
          className={cardClass}
          style={
            sidebar && item.number === selectedThread
              ? { borderWidth: 2, borderColor: "#a855f7" }
              : undefined
          }
          accessibilityState={
            sidebar ? { selected: item.number === selectedThread } : undefined
          }
          onPress={() => navigateToThread(item.number)}
        >
          <View
            className="w-2"
            style={{ backgroundColor: colour || "#d1d5db" }}
          />
          <View
            className={largerCards ? "flex-1 p-3 pl-2.5" : "flex-1 px-2.5 py-2"}
          >
            <View className="flex w-full flex-row items-start justify-between">
              <Text
                className={
                  isRead
                    ? "font-display-medium max-h-20 flex-1 pr-1 text-sm text-gray-700 dark:text-neutral-300"
                    : "font-display-bold max-h-20 flex-1 pr-1 text-sm text-black dark:text-slate-100"
                }
                numberOfLines={2}
              >
                {item.title}
              </Text>
              <View className="flex flex-row items-center gap-x-1">
                {item.isHidden && (
                  <Text className="font-display text-xs text-red-500 dark:text-red-400">
                    Deleted
                  </Text>
                )}
                <PushPinIcon size={14} color={iconColor} />
              </View>
            </View>
            <View
              className={
                largerCards
                  ? "mt-1 flex flex-row items-center"
                  : "mt-0.5 flex flex-row items-center"
              }
            >
              <Text
                className={
                  isRead
                    ? "font-display text-xs text-gray-600 dark:text-neutral-400"
                    : "font-display text-xs text-gray-800 dark:text-slate-200"
                }
              >
                {item.category}
              </Text>
            </View>
          </View>
        </Pressable>
      );
    },
    [
      categoryColourMap,
      navigateToThread,
      theme,
      sidebar,
      selectedThread,
      largerCards,
    ],
  );

  const renderThreadItem = useCallback(
    ({ item }: { item: ThreadUser }) => {
      const colour = categoryColourMap.get(item.category);
      const isRead = item.isSeen;
      const spacingClass = largerCards ? "mb-3" : "mb-2";
      const cardClass = (
        isRead
          ? `mx-1.5 ${spacingClass} flex-row overflow-hidden rounded-l-sm rounded-r-2xl bg-gray-300 dark:bg-neutral-800`
          : `mx-1.5 ${spacingClass} flex-row overflow-hidden rounded-l-sm rounded-r-2xl bg-gray-100 dark:bg-[#333333]`
      ).concat(item.isHidden ? " opacity-60" : "");
      const iconSize = largerCards ? 20 : 15;
      const iconColor = isRead
        ? theme === "dark"
          ? "#a3a3a3"
          : "#4b5563"
        : theme === "dark"
          ? "#e2e8f0"
          : "#111827";
      const titleToneClass = isRead
        ? "font-display-medium text-gray-700 dark:text-neutral-300"
        : "font-display-bold text-black dark:text-slate-100";
      const categoryToneClass = isRead
        ? "font-display text-gray-600 dark:text-neutral-400"
        : "font-display text-gray-800 dark:text-slate-200";
      const metaTextClass = largerCards
        ? isRead
          ? "font-display pl-2 text-gray-600 dark:text-neutral-400"
          : "font-display pl-2 text-gray-800 dark:text-slate-100"
        : isRead
          ? "font-display pl-1.5 text-xs text-gray-600 dark:text-neutral-400"
          : "font-display pl-1.5 text-xs text-gray-800 dark:text-slate-100";
      return (
        <Pressable
          className={cardClass}
          style={
            sidebar && item.number === selectedThread
              ? { borderWidth: 2, borderColor: "#a855f7" }
              : undefined
          }
          accessibilityState={
            sidebar ? { selected: item.number === selectedThread } : undefined
          }
          onPress={() => navigateToThread(item.number)}
        >
          <View
            className="w-2.5"
            style={{ backgroundColor: colour || "#d1d5db" }}
          />
          <View
            className={
              largerCards ? "flex-1 p-4 px-4 pl-3" : "flex-1 px-3 py-2.5 pl-2.5"
            }
          >
            <View
              className={
                sidebar
                  ? "flex-row justify-between gap-2"
                  : "flex w-max flex-row justify-between"
              }
            >
              <Text
                className={
                  sidebar
                    ? `${titleToneClass} flex-1`
                    : `${titleToneClass} max-h-30 w-100 truncate`
                }
                numberOfLines={sidebar ? (largerCards ? 3 : 2) : undefined}
              >
                {item.title}
              </Text>
              <View className="flex flex-row items-center gap-x-1">
                {item.isHidden && (
                  <Text className="font-display text-xs text-red-500 dark:text-red-400">
                    Deleted
                  </Text>
                )}
                {item.isStarred && (
                  <View className="flex flex-row items-center">
                    <StarIcon size={iconSize} color="#f59e0b" weight="fill" />
                  </View>
                )}
                {item.isAnswered && (
                  <CheckIcon
                    size={iconSize}
                    color={theme === "dark" ? "#4ade80" : "#16a34a"}
                  />
                )}
                {item.isPinned && (
                  <PushPinIcon size={iconSize} color={iconColor} />
                )}
              </View>
            </View>
            <View
              className={
                sidebar
                  ? largerCards
                    ? "mt-2 flex-row flex-wrap items-center justify-between gap-x-2 gap-y-1.5"
                    : "mt-1 flex-row flex-wrap items-center justify-between gap-x-2 gap-y-1"
                  : largerCards
                    ? "mt-1 flex flex-row justify-between"
                    : "mt-0.5 flex flex-row items-center justify-between"
              }
            >
              <View className="flex flex-row items-center">
                <Text
                  className={
                    largerCards
                      ? categoryToneClass
                      : `${categoryToneClass} text-xs`
                  }
                >
                  {item.category}
                </Text>
              </View>
              <View
                className={
                  sidebar ? "flex-row flex-wrap gap-y-1" : "flex flex-row"
                }
              >
                {item.replyCount !== 0 && (
                  <View className="flex min-w-10 flex-row items-center">
                    <Text className={metaTextClass}>{item.replyCount}</Text>
                    <ChatsIcon size={iconSize} color={iconColor} />
                  </View>
                )}

                <View className="flex min-w-10 flex-row items-center">
                  <Text className={metaTextClass}>{item.viewCount}</Text>
                  <EyeIcon size={iconSize} color={iconColor} />
                </View>
                <View className="flex min-w-10 flex-row items-center">
                  <Text className={metaTextClass}>{item.voteCount}</Text>

                  <HeartIcon
                    size={iconSize}
                    color={item.isVoted ? "#ef4444" : "#9ca3af"}
                    weight={item.isVoted ? "fill" : "regular"}
                  />
                </View>
              </View>
            </View>
          </View>
        </Pressable>
      );
    },
    [
      categoryColourMap,
      navigateToThread,
      theme,
      sidebar,
      selectedThread,
      largerCards,
    ],
  );

  return (
    <View
      className={
        sidebar ? "flex-1 bg-white dark:bg-black" : "flex h-full dark:bg-black"
      }
    >
      {sidebar && isSearchOpen && (
        <View className="gap-2 border-b border-gray-200 p-3 dark:border-neutral-700">
          <View className="flex-row items-center justify-between">
            <Text className="font-display-bold dark:text-slate-100">
              Search threads
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close search"
              hitSlop={8}
              onPress={() => {
                clearSearch();
                closeSidebarSearch();
              }}
            >
              <Ionicons
                name="close"
                size={24}
                color={theme === "dark" ? "white" : "black"}
              />
            </Pressable>
          </View>
          <TextInput
            ref={searchInput}
            accessibilityLabel="Search course threads"
            placeholder="Search threads..."
            placeholderTextColor="#9ca3af"
            className="font-display rounded-lg border border-gray-200 px-3 py-2 text-gray-800 dark:border-neutral-700 dark:text-slate-100"
            value={searchCourseId === courseIdNum ? (searchQuery ?? "") : ""}
            onChangeText={(query) =>
              setSearchQuery(courseIdNum, query, searchSort)
            }
            returnKeyType="search"
          />
          {isSearchMode && (
            <View className="flex-row flex-wrap gap-2">
              {["relevance", "newest", "oldest"].map((sort) => (
                <Pressable
                  key={sort}
                  accessibilityRole="button"
                  accessibilityState={{ selected: searchSort === sort }}
                  onPress={() => setSearchQuery(courseIdNum, searchQuery, sort)}
                  className={
                    searchSort === sort
                      ? "rounded-lg bg-purple-200 px-2 py-2"
                      : "rounded-lg bg-gray-200 px-2 py-2 dark:bg-neutral-700"
                  }
                >
                  <Text
                    className={
                      searchSort === sort
                        ? "font-display text-purple-900"
                        : "font-display dark:text-slate-100"
                    }
                  >
                    {sort.charAt(0).toUpperCase() + sort.slice(1)}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      )}
      {/* Search results banner */}
      {isSearchMode && (
        <View
          className="mx-4 mt-4 mb-3 flex-row items-center rounded-xl px-3 py-2.5"
          style={{ backgroundColor: "#f3e8ff" }}
        >
          <Ionicons name="search" size={16} color="#70069e" />
          <Text
            className="font-display flex-1 px-2 text-sm text-purple-900"
            numberOfLines={1}
          >
            Results for "{searchQuery}"
          </Text>
          {isSearching && (
            <ActivityIndicator
              size="small"
              color="#70069e"
              style={{ marginRight: 8 }}
            />
          )}
          <Pressable onPress={clearSearch}>
            <Ionicons name="close-circle" size={20} color="#70069e" />
          </Pressable>
        </View>
      )}

      {/* Category chips — hidden in search mode */}
      {!isSearchMode && courseCategories && (
        <ScrollView
          horizontal={true}
          className="mb-3 h-25 px-2 pt-4"
          style={
            sidebar ? { flexGrow: 0, flexShrink: 0, height: 84 } : undefined
          }
          contentContainerClassName="flex-row gap-x-2"
        >
          {courseCategories.map((category) => {
            const isActive = currentCategory === category.name;
            const colour = categoryColourMap.get(category.name) || "#eab308";
            return (
              <Pressable
                key={category.name}
                className="h-12 items-center justify-center rounded-xl px-3"
                style={
                  isActive
                    ? { borderWidth: 2, borderColor: colour }
                    : { backgroundColor: colour }
                }
                onPress={() => {
                  setCategory(
                    courseIdNum,
                    isActive ? undefined : category.name,
                  );
                }}
              >
                <Text
                  className="font-display-bold text-center"
                  style={isActive ? { color: colour } : { color: "white" }}
                >
                  {category.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      {/* Drafts banner */}
      {!isSearchMode && courseDrafts.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`View ${courseDrafts.length} saved drafts`}
          onPress={() => setDraftsModalOpen(true)}
          className="mx-3 mb-2 flex-row items-center justify-between rounded-xl border border-purple-200 bg-purple-50 px-3 py-2 active:bg-purple-100 dark:border-purple-900 dark:bg-purple-950/40 dark:active:bg-purple-950"
        >
          <View className="flex-row items-center gap-x-2">
            <FileTextIcon size={16} color="#70069e" weight="fill" />
            <Text className="font-display-semibold text-sm text-purple-900 dark:text-purple-200">
              Drafts ({courseDrafts.length})
            </Text>
          </View>
          <CaretRightIcon size={15} color="#70069e" weight="bold" />
        </Pressable>
      )}

      {/* Pinned threads — hidden in search mode */}
      {!isSearchMode && pinnedThreads.length > 0 && (
        <View className="mt-2 mb-3">
          <Text className="font-display-bold mb-1.5 px-4 text-sm text-gray-600 dark:text-slate-100">
            Pinned
          </Text>
          <FlatList
            data={pinnedThreads}
            keyExtractor={(item) => item.id.toString()}
            renderItem={renderPinnedThreadItem}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{
              paddingHorizontal: 6,
              paddingVertical: 4,
            }}
          />
        </View>
      )}

      <FlatList
        data={isSearchMode ? searchResults : regularThreads}
        keyExtractor={(item) => item.id.toString()}
        renderItem={renderThreadItem}
        onEndReached={isSearchMode ? undefined : fetchMore}
        onRefresh={isSearchMode ? undefined : refresh}
        refreshing={isSearchMode ? false : refreshing}
        className={sidebar ? "flex-1" : "h-full"}
        contentOffset={{ x: 0, y: initialOffset }}
        onScroll={(event) =>
          scrollOffsets.current.set(
            String(courseIdNum),
            event.nativeEvent.contentOffset.y,
          )
        }
        scrollEventThrottle={100}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: 8,
          paddingBottom: sidebar ? 24 : 88,
        }}
        ListEmptyComponent={
          <View className="flex-1 items-center justify-center py-10">
            <Text className="text-gray-500 dark:text-slate-100">
              {isSearchMode
                ? isSearching
                  ? "Searching..."
                  : "No threads match your search"
                : loading
                  ? "Loading threads..."
                  : "No threads found"}
            </Text>
          </View>
        }
      />

      {!sidebar && !isCourseReadonly && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New thread"
          onPress={handleOpenNewThread}
          className="absolute right-4 bottom-5 size-14 items-center justify-center rounded-2xl bg-[#70069e] active:bg-purple-900"
          style={{
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 3 },
            shadowOpacity: 0.25,
            shadowRadius: 5,
            elevation: 6,
          }}
        >
          <NotePencilIcon size={24} color="white" weight="fill" />
        </Pressable>
      )}

      {composerOpen && (
        <ThreadComposerModal
          visible
          mode="create"
          courseId={courseIdNum}
          initialCategory={currentCategory}
          initialDraft={activeNewThreadDraft}
          onClose={() => {
            setComposerOpen(false);
            setActiveNewThreadDraft(null);
          }}
          onSuccess={handleThreadCreated}
        />
      )}

      {draftsModalOpen && (
        <DraftsModal
          visible
          courseId={courseIdNum}
          drafts={courseDrafts}
          onClose={() => setDraftsModalOpen(false)}
          onSelectDraft={handleSelectDraft}
          onNewThread={handleOpenNewThread}
        />
      )}
    </View>
  );
}
