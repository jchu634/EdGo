import "@/global.css";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Stack, useGlobalSearchParams, useRouter } from "expo-router";
import { NotePencilIcon } from "phosphor-react-native";
import {
  Component,
  type ErrorInfo,
  type ReactNode,
  Suspense,
  useCallback,
  useMemo,
  useState,
} from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  Text,
  View,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUniwind } from "uniwind";
import CourseFrame from "@/src/components/CourseFrame";
import OfflineBanner from "@/src/components/OfflineBanner";
import ThreadComposerModal from "@/src/components/ThreadComposerModal";
import UserAvatar from "@/src/components/UserAvatar";
import { AppRuntimeProvider } from "@/src/lib/effect/runtime";
import type { PostThreadResponseThreadT } from "@/src/lib/mutations";
import {
  getCachedCourse,
  getCachedCourseRole,
  isStaffRole,
} from "@/src/lib/storage";
import { AppBootstrap } from "@/src/providers/appBootstrap";
import {
  AuthSessionProvider,
  useAuthSession,
} from "@/src/providers/authSessionProvider";
import {
  CourseLayoutProvider,
  useCourseLayout,
} from "@/src/providers/courseLayoutProvider";
import { HighlighterProvider } from "@/src/providers/highlightProvider";
import { ModalProvider, useSearchModal } from "@/src/providers/modalProvider";
import { NetworkProvider } from "@/src/providers/networkProvider";
import { NotificationProvider } from "@/src/providers/notificationProvider";

function parseCourseIdParam(courseid: string | string[] | undefined): number {
  if (!courseid || (Array.isArray(courseid) && courseid.length === 0)) {
    return Number.NaN;
  }
  return Number(Array.isArray(courseid) ? courseid[0] : courseid);
}

function HeaderLeft() {
  const { courseid } = useGlobalSearchParams();
  const normalizedCourseId = parseCourseIdParam(courseid);
  const course = Number.isNaN(normalizedCourseId)
    ? null
    : getCachedCourse(normalizedCourseId);
  return (
    <>
      {course && (
        <Text className="font-display-medium line-clamp-1 h-6 w-3/4 truncate text-white">
          {course.name}
        </Text>
      )}
    </>
  );
}
function HeaderRight() {
  const router = useRouter();
  const { courseid } = useGlobalSearchParams();
  const { openSearch } = useSearchModal();
  const { isWide, openSidebarSearch } = useCourseLayout();

  const normalizedCourseId = parseCourseIdParam(courseid);
  const isInCourse = !Number.isNaN(normalizedCourseId);

  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      {isInCourse && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search threads"
          onPress={() =>
            isWide ? openSidebarSearch() : openSearch(normalizedCourseId)
          }
          style={{ marginRight: 16 }}
        >
          <Ionicons name="search" size={24} color="white" />
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Settings"
        onPress={() => router.navigate("/settings")}
      >
        <UserAvatar size={30} variant="header" />
      </Pressable>
    </View>
  );
}

function WideCourseHeader() {
  const { courseId, hasThread } = useCourseLayout();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const course = courseId !== null ? getCachedCourse(courseId) : null;

  return (
    <View
      style={{
        backgroundColor: "#70069e",
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <View
        style={{
          height: 56,
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 16,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hasThread ? "Back to course" : "Back"}
          hitSlop={8}
          style={{ padding: 8, marginRight: 16 }}
          onPress={() => {
            if (hasThread && courseId !== null)
              router.dismissTo(`/courses/${courseId}`);
            else if (router.canGoBack()) router.back();
            else router.replace("/");
          }}
        >
          <Ionicons name="arrow-back" size={24} color="white" />
        </Pressable>
        <Text
          className="font-display-medium flex-1 text-white"
          numberOfLines={1}
          style={{ marginRight: 16 }}
        >
          {course?.name ?? "Course threads"}
        </Text>
        <HeaderRight />
      </View>
    </View>
  );
}

function WideCourseNewThreadFab() {
  const { courseId, categories, selectedThread } = useCourseLayout();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [composerOpen, setComposerOpen] = useState(false);

  const course = useMemo(
    () => (courseId !== null ? getCachedCourse(courseId) : undefined),
    [courseId],
  );
  const courseRole = useMemo(
    () => (courseId !== null ? getCachedCourseRole(courseId) : undefined),
    [courseId],
  );
  const isCourseReadonly =
    Boolean(course?.settings.discussion.readonly) && !isStaffRole(courseRole);

  const handleThreadCreated = useCallback(
    (created: PostThreadResponseThreadT) => {
      setComposerOpen(false);
      if (courseId === null) return;
      const targetUrl = `/courses/${courseId}/${created.number}` as const;
      if (selectedThread !== undefined) {
        router.replace(targetUrl);
      } else {
        router.navigate(targetUrl);
      }
    },
    [courseId, router, selectedThread],
  );

  if (courseId === null || isCourseReadonly) return null;

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="New thread"
        onPress={() => setComposerOpen(true)}
        className="absolute size-14 items-center justify-center rounded-2xl bg-[#70069e] active:bg-purple-900"
        style={{
          right: 16 + insets.right,
          bottom: 20 + insets.bottom,
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 3 },
          shadowOpacity: 0.25,
          shadowRadius: 5,
          elevation: 6,
        }}
      >
        <NotePencilIcon size={24} color="white" weight="fill" />
      </Pressable>
      {composerOpen && (
        <ThreadComposerModal
          visible
          mode="create"
          courseId={courseId}
          initialCategory={categories[courseId]}
          onClose={() => setComposerOpen(false)}
          onSuccess={handleThreadCreated}
        />
      )}
    </>
  );
}

function AppNavigator() {
  const insets = useSafeAreaInsets();
  const { isWide } = useCourseLayout();
  const { theme } = useUniwind();
  const { apiKey } = useAuthSession();

  return (
    <CourseFrame
      header={<WideCourseHeader />}
      floatingAction={<WideCourseNewThreadFab />}
    >
      <Stack
        screenOptions={({ route }) => {
          const isWideCourse = isWide && route.name.startsWith("courses/");
          return {
            headerShown: !isWideCourse,
            animation: isWideCourse ? "none" : "default",
            headerStyle: { backgroundColor: "#70069e" },
            headerTintColor: "white",
            headerTitle: "",
            headerBackVisible: true,
            headerLeft: () => <HeaderLeft />,
            headerRight: () => <HeaderRight />,
            contentStyle: {
              ...((route.name.startsWith("courses/") ||
                route.name.startsWith("settings/")) && {
                backgroundColor: theme === "dark" ? "#000000" : "#ffffff",
              }),
              paddingBottom: Platform.OS === "android" ? insets.bottom : 0,
            },
          };
        }}
      >
        <Stack.Protected guard={!!apiKey}>
          <Stack.Screen name="index" />
          <Stack.Screen name="courses/[courseid]/index" />
          <Stack.Screen name="courses/[courseid]/[thread]/index" />
          <Stack.Screen name="courses/[courseid]/[thread]/[commentid]" />
          <Stack.Screen
            name="settings/index"
            options={{
              headerTitle: "Settings",
              headerTitleStyle: {
                fontFamily: "Rokkitt_700Bold",
                fontSize: 22,
                color: "white",
              },
              headerLeft: undefined,
              headerRight: () => null,
            }}
          />
          <Stack.Screen
            name="settings/developer"
            options={{
              headerTitle: "Developer Settings",
              headerTitleStyle: {
                fontFamily: "Rokkitt_700Bold",
                fontSize: 22,
                color: "white",
              },
              headerLeft: undefined,
              headerRight: () => null,
            }}
          />
        </Stack.Protected>
        <Stack.Protected guard={!apiKey}>
          <Stack.Screen name="api-key" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Screen
          name="settings/benchmark"
          options={{
            headerTitle: "Performance Benchmarks",
            headerTitleStyle: {
              fontFamily: "Rokkitt_700Bold",
              fontSize: 22,
              color: "white",
            },
            headerLeft: undefined,
            headerRight: () => null,
          }}
        />
      </Stack>
    </CourseFrame>
  );
}

class RootErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[RootErrorBoundary] Uncaught error:", error, info);
  }

  handleRetry = () => {
    this.setState({ error: null });
  };

  render() {
    if (this.state.error) {
      return (
        <View
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
            backgroundColor: "#ffffff",
          }}
        >
          <Text
            style={{
              fontSize: 20,
              fontWeight: "700",
              marginBottom: 8,
              color: "#111827",
            }}
          >
            Something went wrong
          </Text>
          <Text
            style={{
              fontSize: 14,
              color: "#4b5563",
              textAlign: "center",
              marginBottom: 20,
            }}
          >
            {this.state.error.message || "An unexpected error occurred."}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={this.handleRetry}
            style={{
              backgroundColor: "#70069e",
              paddingHorizontal: 20,
              paddingVertical: 10,
              borderRadius: 10,
            }}
          >
            <Text style={{ color: "#ffffff", fontWeight: "600" }}>
              Try again
            </Text>
          </Pressable>
        </View>
      );
    }

    return this.props.children;
  }
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <RootErrorBoundary>
        <Suspense fallback={<ActivityIndicator size="large" />}>
          <AppBootstrap>
            <AppRuntimeProvider>
              <AuthSessionProvider>
                <NotificationProvider>
                  <NetworkProvider>
                    <HighlighterProvider>
                      <CourseLayoutProvider>
                        <ModalProvider>
                          <View style={{ flex: 1 }}>
                            <OfflineBanner />
                            <AppNavigator />
                          </View>
                        </ModalProvider>
                      </CourseLayoutProvider>
                    </HighlighterProvider>
                  </NetworkProvider>
                </NotificationProvider>
              </AuthSessionProvider>
            </AppRuntimeProvider>
          </AppBootstrap>
        </Suspense>
      </RootErrorBoundary>
    </GestureHandlerRootView>
  );
}
