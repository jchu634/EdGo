import { and, asc, desc, eq, sql } from "drizzle-orm";
import { useLiveQuery } from "drizzle-orm/expo-sqlite/async";
import { Effect, Fiber } from "effect";
import * as Clipboard from "expo-clipboard";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import {
  ArrowRightIcon,
  ArrowSquareOutIcon,
  CheckIcon,
  CopyIcon,
} from "phosphor-react-native";
import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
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
import {
  ConfirmDialog,
  type ConfirmDialogConfig,
  Dialog,
  DialogButton,
} from "@/src/components/Dialog";
import ImageViewer, { type ViewedImage } from "@/src/components/ImageViewer";
import { type ThreadUser, threadsTable } from "@/src/db/schema";
import { searchAndSyncThreads } from "@/src/lib/threads";
import { escapeLike } from "@/src/lib/utils";
import { useDb } from "@/src/providers/dbProvider";

interface LinkTextContextValue {
  openLink: (url: string) => void;
  showMenu: (url: string) => void;
}

const LinkTextContext = createContext<LinkTextContextValue>({
  openLink: () => {},
  showMenu: () => {},
});

export function useLinkTextContext() {
  return useContext(LinkTextContext);
}

interface SearchModalContextValue {
  openSearch: (courseId: number) => void;
}

const SearchModalContext = createContext<SearchModalContextValue>({
  openSearch: () => {},
});

export function useSearchModal() {
  return useContext(SearchModalContext);
}

interface ImageViewerContextValue {
  openImage: (image: ViewedImage) => void;
  closeImage: () => void;
}

const ImageViewerContext = createContext<ImageViewerContextValue>({
  openImage: () => {},
  closeImage: () => {},
});

export function useImageViewer() {
  return useContext(ImageViewerContext);
}

interface SearchQueryContextValue {
  searchQuery: string | null;
  searchCourseId: number | null;
  searchSort: string;
  setSearchQuery: (courseId: number, q: string | null, sort?: string) => void;
  clearSearch: () => void;
}

const SearchQueryContext = createContext<SearchQueryContextValue>({
  searchQuery: null,
  searchCourseId: null,
  searchSort: "relevance",
  setSearchQuery: () => {},
  clearSearch: () => {},
});

export function useSearchQuery() {
  return useContext(SearchQueryContext);
}

interface DialogContextValue {
  showDialog: (config: ConfirmDialogConfig) => void;
  dismissDialog: () => void;
}

const DialogContext = createContext<DialogContextValue>({
  showDialog: () => {},
  dismissDialog: () => {},
});

export function useDialog() {
  return useContext(DialogContext);
}

function SearchModal({
  courseId,
  onClose,
}: {
  courseId: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const db = useDb();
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

  const sortTypes = ["relevance", "newest", "oldest"];

  const orderByClause =
    sort === "oldest"
      ? [desc(threadsTable.isPinned), asc(threadsTable.id)]
      : [desc(threadsTable.isPinned), desc(threadsTable.id)];

  const [isSearchingApi, setIsSearchingApi] = useState(false);
  const fiberRef = useRef<Fiber.Fiber<any, any> | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function triggerApiSearch(searchQuery: string, sortOverride?: string) {
    const effectiveSort = sortOverride ?? sort;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (fiberRef.current) {
      Effect.runFork(Fiber.interrupt(fiberRef.current));
      fiberRef.current = null;
    }

    const trimmed = searchQuery.trim();
    if (trimmed.length === 0) {
      setIsSearchingApi(false);
      return;
    }

    setIsSearchingApi(true);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;

      const program = searchAndSyncThreads(db, courseId, trimmed, {
        sort: effectiveSort,
      }).pipe(
        Effect.tapError((err) =>
          Effect.sync(() => {
            console.error("Search failed:", err);
          }),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            setIsSearchingApi(false);
          }),
        ),
      );
      fiberRef.current = Effect.runFork(program);
    }, 300);
  }

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      if (fiberRef.current) Effect.runFork(Fiber.interrupt(fiberRef.current));
    };
  }, []);

  const { data: localResults } = useLiveQuery(
    query.trim().length > 0
      ? db
          .select()
          .from(threadsTable)
          .where(
            and(
              eq(threadsTable.courseId, courseId),
              sql`${threadsTable.title} LIKE ${"%" + escapeLike(query.trim()) + "%"} ESCAPE '\\'`,
            ),
          )
          .orderBy(...orderByClause)
          .limit(50)
      : db
          .select()
          .from(threadsTable)
          .where(eq(threadsTable.courseId, courseId))
          .orderBy(...orderByClause)
          .limit(50),
    [courseId, query, sort],
  );

  const results = localResults ?? [];

  function handlePressThread(thread: ThreadUser) {
    onClose();
    router.push(`/courses/${courseId}/${thread.number}`);
  }

  function handlePersistSearch() {
    if (query.trim()) {
      setContextQuery(courseId, query.trim(), sort);
    }
    onClose();
  }

  function renderThread({ item }: { item: ThreadUser }) {
    return (
      <Pressable
        onPress={() => handlePressThread(item)}
        className="border-b border-neutral-100 px-4 py-3 active:bg-neutral-50 dark:border-neutral-800 dark:active:bg-neutral-800"
      >
        <Text
          className="font-display text-sm text-neutral-800 dark:text-slate-100"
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
              onChangeText={(text) => {
                setQuery(text);
                triggerApiSearch(text);
              }}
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
            {sortTypes.map((s) => {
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
                    if (query.trim().length > 0) triggerApiSearch(query, s);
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

// ---------------------------------------------------------------------------
// ModalProvider — single provider for dialogs, link-text modal & search modal
// ---------------------------------------------------------------------------

export function ModalProvider({ children }: { children: React.ReactNode }) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";

  const [activeHref, setActiveHref] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [dialogConfig, setDialogConfig] = useState<ConfirmDialogConfig | null>(
    null,
  );

  const [searchCourseId, setSearchCourseId] = useState<number | null>(null);
  const [viewedImage, setViewedImage] = useState<ViewedImage | null>(null);

  const [searchQuery, setSearchQueryState] = useState<string | null>(null);
  const [searchQueryCourseId, setSearchQueryCourseId] = useState<number | null>(
    null,
  );
  const [searchSort, setSearchSort] = useState<string>("relevance");

  function setSearchQuery(courseId: number, q: string | null, sort?: string) {
    setSearchQueryState(q);
    setSearchQueryCourseId(q ? courseId : null);
    if (sort) setSearchSort(sort);
  }

  function clearSearch() {
    setSearchQueryState(null);
    setSearchQueryCourseId(null);
  }

  async function openExternalUrl(url: string) {
    const trimmed = url.trim().toLowerCase();
    if (
      !trimmed.startsWith("http://") &&
      !trimmed.startsWith("https://") &&
      !trimmed.startsWith("mailto:")
    )
      return;
    try {
      if (trimmed.startsWith("mailto:")) {
        await Linking.openURL(url);
        return;
      }
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
      }
    } catch (err) {
      console.error("Failed to open URL:", err);
    }
  }

  const dismissMenu = useCallback(() => {
    if (copyTimeoutRef.current) {
      clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = null;
    }
    setActiveHref(null);
    setCopied(false);
  }, []);

  const showMenu = useCallback((url: string) => {
    if (copyTimeoutRef.current) {
      clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = null;
    }
    setActiveHref(url);
    setCopied(false);
    setSearchCourseId(null);
    setViewedImage(null);
    setDialogConfig(null);
  }, []);

  const showDialog = useCallback(
    (config: ConfirmDialogConfig) => {
      dismissMenu();
      setSearchCourseId(null);
      setViewedImage(null);
      setDialogConfig(config);
    },
    [dismissMenu],
  );

  const dismissDialog = useCallback(() => {
    setDialogConfig(null);
  }, []);

  async function handleCopy() {
    if (!activeHref) return;
    await Clipboard.setStringAsync(activeHref);
    setCopied(true);
    if (copyTimeoutRef.current) {
      clearTimeout(copyTimeoutRef.current);
    }
    copyTimeoutRef.current = setTimeout(() => {
      setActiveHref(null);
      setCopied(false);
      copyTimeoutRef.current = null;
    }, 800);
  }

  function handleOpen() {
    if (!activeHref) return;
    const url = activeHref;
    dismissMenu();
    openExternalUrl(url);
  }

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  function openSearch(courseId: number) {
    dismissMenu();
    setViewedImage(null);
    setDialogConfig(null);
    setSearchCourseId(courseId);
  }

  function closeSearch() {
    setSearchCourseId(null);
  }

  function openImage(image: ViewedImage) {
    dismissMenu();
    setSearchCourseId(null);
    setDialogConfig(null);
    setViewedImage(image);
  }

  function closeImage() {
    setViewedImage(null);
  }

  const handleDialogConfirm = () => {
    const config = dialogConfig;
    setDialogConfig(null);
    config?.onConfirm?.();
  };

  const handleDialogCancel = () => {
    const config = dialogConfig;
    setDialogConfig(null);
    if (config?.onCancel) {
      config.onCancel();
    } else if (config?.cancelLabel === null) {
      config.onConfirm?.();
    }
  };

  return (
    <DialogContext.Provider value={{ showDialog, dismissDialog }}>
      <LinkTextContext.Provider value={{ openLink: openExternalUrl, showMenu }}>
        <SearchModalContext.Provider value={{ openSearch }}>
          <ImageViewerContext.Provider value={{ openImage, closeImage }}>
            <SearchQueryContext.Provider
              value={{
                searchQuery,
                searchCourseId: searchQueryCourseId,
                searchSort,
                setSearchQuery,
                clearSearch,
              }}
            >
              {children}

              {/* Link-text context menu dialog */}
              <Dialog
                visible={activeHref !== null}
                onClose={dismissMenu}
                title="Link Options"
                closeLabel="Close link options"
                size="sm"
                footer={
                  <View className="flex-row items-center gap-x-2">
                    <DialogButton
                      label={copied ? "Copied!" : "Copy Link"}
                      variant={copied ? "success" : "secondary"}
                      fullWidth
                      onPress={handleCopy}
                      icon={
                        copied ? (
                          <CheckIcon
                            size={15}
                            color={isDark ? "#34d399" : "#047857"}
                            weight="bold"
                          />
                        ) : (
                          <CopyIcon
                            size={15}
                            color={isDark ? "#e2e8f0" : "#374151"}
                            weight="bold"
                          />
                        )
                      }
                    />
                    <DialogButton
                      label="Open Link"
                      variant="primary"
                      fullWidth
                      onPress={handleOpen}
                      icon={
                        <ArrowSquareOutIcon
                          size={15}
                          color="#ffffff"
                          weight="bold"
                        />
                      }
                    />
                  </View>
                }
              >
                <View className="rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5 dark:border-neutral-800 dark:bg-neutral-950">
                  <Text
                    className="font-mono text-xs leading-4 text-neutral-700 dark:text-neutral-300"
                    numberOfLines={3}
                    ellipsizeMode="middle"
                    selectable
                  >
                    {activeHref}
                  </Text>
                </View>
              </Dialog>

              {/* Global confirmation / alert dialog */}
              <ConfirmDialog
                visible={dialogConfig !== null}
                title={dialogConfig?.title ?? ""}
                message={dialogConfig?.message}
                variant={dialogConfig?.variant}
                confirmLabel={dialogConfig?.confirmLabel}
                cancelLabel={dialogConfig?.cancelLabel}
                dismissOnBackdropPress={dialogConfig?.dismissOnBackdropPress}
                onConfirm={handleDialogConfirm}
                onCancel={handleDialogCancel}
              />

              {/* Search modal — only mounted when active */}
              {searchCourseId !== null && (
                <SearchModal courseId={searchCourseId} onClose={closeSearch} />
              )}

              {viewedImage !== null && (
                <ImageViewer image={viewedImage} onClose={closeImage} />
              )}
            </SearchQueryContext.Provider>
          </ImageViewerContext.Provider>
        </SearchModalContext.Provider>
      </LinkTextContext.Provider>
    </DialogContext.Provider>
  );
}
