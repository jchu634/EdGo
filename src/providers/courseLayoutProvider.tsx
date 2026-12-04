import { useGlobalSearchParams, usePathname } from "expo-router";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

function useCourseLayoutState() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const params = useGlobalSearchParams<{
    courseid?: string;
    thread?: string;
  }>();
  const parsedCourseId = Number(params.courseid);
  const courseId =
    pathname.startsWith("/courses/") && Number.isFinite(parsedCourseId)
      ? parsedCourseId
      : null;
  const availableWidth = width - insets.left - insets.right;
  const isWide = availableWidth >= 720;
  const hasThread = courseId !== null && params.thread !== undefined;
  const activeThreadKey = hasThread ? `${courseId}:${params.thread}` : null;
  const [fullscreenThreadKey, setFullscreenThreadKey] = useState<string | null>(
    null,
  );
  const [searchRequest, setSearchRequest] = useState(0);
  const [searchOpenCourseId, setSearchOpenCourseId] = useState<number | null>(
    null,
  );
  const [categories, setCategories] = useState<
    Record<number, string | undefined>
  >({});
  const scrollOffsets = useRef(new Map<string, number>());
  const isFullscreen =
    isWide &&
    activeThreadKey !== null &&
    fullscreenThreadKey === activeThreadKey;

  const setCategory = useCallback(
    (course: number, category: string | undefined) => {
      setCategories((previous) => ({ ...previous, [course]: category }));
    },
    [],
  );
  const toggleFullscreen = useCallback(() => {
    setFullscreenThreadKey(isFullscreen ? null : activeThreadKey);
  }, [isFullscreen, activeThreadKey]);
  const openSidebarSearch = useCallback(() => {
    setFullscreenThreadKey(null);
    setSearchOpenCourseId(courseId);
    setSearchRequest((previous) => previous + 1);
  }, [courseId]);
  const closeSidebarSearch = useCallback(() => {
    setSearchOpenCourseId(null);
  }, []);

  const selectedThread = hasThread ? Number(params.thread) : undefined;
  const isSearchOpen = searchOpenCourseId === courseId && courseId !== null;

  return useMemo(
    () => ({
      courseId,
      selectedThread,
      isWide,
      isFullscreen,
      hasThread,
      isSearchOpen,
      searchRequest,
      categories,
      scrollOffsets,
      setCategory,
      toggleFullscreen,
      openSidebarSearch,
      closeSidebarSearch,
    }),
    [
      courseId,
      selectedThread,
      isWide,
      isFullscreen,
      hasThread,
      isSearchOpen,
      searchRequest,
      categories,
      setCategory,
      toggleFullscreen,
      openSidebarSearch,
      closeSidebarSearch,
    ],
  );
}

const CourseLayoutContext = createContext<ReturnType<
  typeof useCourseLayoutState
> | null>(null);

export function CourseLayoutProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const value = useCourseLayoutState();
  return (
    <CourseLayoutContext.Provider value={value}>
      {children}
    </CourseLayoutContext.Provider>
  );
}

export function useCourseLayout() {
  const context = useContext(CourseLayoutContext);
  if (!context) throw new Error("CourseLayoutProvider is required");
  return context;
}
