import { render } from "@testing-library/react-native";
import type { ThreadUser } from "@/src/db/schema";

const mockRouter = {
  push: jest.fn(),
  navigate: jest.fn(),
  replace: jest.fn(),
  setParams: jest.fn(),
};

let mockPinnedThreads: ThreadUser[] = [];
let mockRegularThreads: ThreadUser[] = [];
let mockSearchResults: ThreadUser[] = [];

jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  usePathname: () => "/courses/101",
  useLocalSearchParams: () => ({}),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock("@expo/vector-icons/Ionicons", () => {
  const ReactMod = require("react");
  return {
    __esModule: true,
    default: (props: Record<string, unknown>) =>
      ReactMod.createElement("Ionicons", props),
  };
});

jest.mock("phosphor-react-native", () => {
  const ReactMod = require("react");
  return new Proxy(
    {},
    {
      get(_target, prop) {
        return (props: Record<string, unknown>) =>
          ReactMod.createElement(String(prop), props);
      },
    },
  );
});

jest.mock("react-native-mmkv", () => ({
  useMMKVBoolean: () => [false, jest.fn()],
  createMMKV: jest.fn(() => ({})),
}));

jest.mock("@/src/lib/effect/runtime", () => ({
  useAppRuntime: () => ({ runFork: jest.fn() }),
}));

jest.mock("@/src/providers/courseLayoutProvider", () => ({
  useCourseLayout: () => ({
    categories: {},
    setCategory: jest.fn(),
    selectedThread: undefined,
    searchRequest: 0,
    isSearchOpen: false,
    closeSidebarSearch: jest.fn(),
    scrollOffsets: { current: new Map<string, number>() },
  }),
}));

jest.mock("@/src/hooks/threads/useThreadsDbQuery", () => ({
  useThreadsDbQuery: () => ({
    pinnedThreads: mockPinnedThreads,
    regularThreads: mockRegularThreads,
  }),
}));

jest.mock("@/src/hooks/threads/useThreadsSync", () => ({
  useThreadsSync: () => ({
    loading: false,
    refreshing: false,
    fetchMore: jest.fn(),
    refresh: jest.fn(),
  }),
}));

jest.mock("@/src/hooks/search/useSearchDbQuery", () => ({
  useSearchDbQuery: () => ({
    searchResults: mockSearchResults,
  }),
}));

jest.mock("@/src/hooks/search/useSearchSync", () => ({
  useSearchSync: () => ({ isSearching: false }),
}));

jest.mock("@/src/hooks/useDrafts", () => ({
  useCourseDrafts: () => [],
}));

jest.mock("@/src/lib/storage", () => ({
  getCachedCourse: () => ({
    id: 101,
    code: "CS101",
    name: "Intro",
    settings: { discussion: { categories: [], readonly: false } },
  }),
  getCachedCourseRole: () => "student",
  isStaffRole: () => false,
  settings: null,
}));

jest.mock("@/src/components/DraftsModal", () => () => null);
jest.mock("@/src/components/ThreadComposerModal", () => () => null);

import CourseThreadList from "@/src/components/CourseThreadList";
import RecentThreadCard from "@/src/components/RecentThreadCard";
import SearchModal from "@/src/components/SearchModal";

function makeThreadRow(overrides: Partial<ThreadUser>): ThreadUser {
  return {
    id: 1,
    courseId: 101,
    title: "Sample thread",
    number: 1,
    userId: 10,
    type: "question",
    content: "<document/>",
    document: "",
    category: "General",
    subcategory: "",
    subsubcategory: "",
    starCount: 0,
    viewCount: 12,
    voteCount: 3,
    replyCount: 2,
    isPinned: false,
    isAnswered: false,
    isStudentAnswered: false,
    isStaffAnswered: false,
    isAnonymous: false,
    isStarred: false,
    isVoted: false,
    isSeen: false,
    isHidden: false,
    user: { id: 10, name: "Alice", avatar: null },
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: null,
    ...overrides,
  };
}

function findCardClassForTitle(
  screen: Awaited<ReturnType<typeof render>>,
  title: string,
  matchCardClass: (className: string) => boolean,
): { cardClass: string; titleClass: string } {
  const titleNode = screen.getByText(title);
  let current = titleNode.parent;
  while (current) {
    const className = String(current.props.className ?? "");
    if (matchCardClass(className)) {
      return {
        cardClass: className,
        titleClass: String(titleNode.props.className ?? ""),
      };
    }
    current = current.parent;
  }
  throw new Error(`Could not find thread card with title "${title}"`);
}

describe("Unread vs read thread styling", () => {
  beforeEach(() => {
    mockPinnedThreads = [];
    mockRegularThreads = [];
    mockSearchResults = [];
  });

  test("CourseThreadList styles unread threads lighter than read threads for both pinned and regular cards", async () => {
    mockPinnedThreads = [
      makeThreadRow({
        id: 1,
        number: 1,
        title: "Pinned unread",
        isPinned: true,
        isSeen: false,
      }),
      makeThreadRow({
        id: 2,
        number: 2,
        title: "Pinned read",
        isPinned: true,
        isSeen: true,
      }),
    ];
    mockRegularThreads = [
      makeThreadRow({
        id: 3,
        number: 3,
        title: "Regular unread",
        isSeen: false,
      }),
      makeThreadRow({
        id: 4,
        number: 4,
        title: "Regular read",
        isSeen: true,
      }),
    ];

    const screen = await render(<CourseThreadList courseId={101} />);
    const isCard = (cls: string) => cls.includes("rounded-r-2xl");

    const pinnedUnread = findCardClassForTitle(screen, "Pinned unread", isCard);
    const pinnedRead = findCardClassForTitle(screen, "Pinned read", isCard);
    expect(pinnedUnread.cardClass).toContain("bg-gray-100");
    expect(pinnedUnread.cardClass).toContain("dark:bg-[#333333]");
    expect(pinnedUnread.titleClass).toContain("font-display-bold");

    expect(pinnedRead.cardClass).toContain("bg-gray-300");
    expect(pinnedRead.cardClass).toContain("dark:bg-neutral-800");
    expect(pinnedRead.titleClass).toContain("font-display-medium");

    const regularUnread = findCardClassForTitle(
      screen,
      "Regular unread",
      isCard,
    );
    const regularRead = findCardClassForTitle(screen, "Regular read", isCard);
    expect(regularUnread.cardClass).toContain("bg-gray-100");
    expect(regularUnread.cardClass).toContain("dark:bg-[#333333]");
    expect(regularUnread.titleClass).toContain("font-display-bold");

    expect(regularRead.cardClass).toContain("bg-gray-300");
    expect(regularRead.cardClass).toContain("dark:bg-neutral-800");
    expect(regularRead.titleClass).toContain("font-display-medium");

    await screen.unmount();
  });

  test("RecentThreadCard renders unread threads lighter than read threads", async () => {
    const unreadScreen = await render(
      <RecentThreadCard
        title="Unread recent"
        courseCode="CS101"
        colour="#16DB93"
        replyCount={2}
        viewCount={10}
        voteCount={1}
        largerCards={false}
        isSeen={false}
        onPress={jest.fn()}
      />,
    );
    const readScreen = await render(
      <RecentThreadCard
        title="Read recent"
        courseCode="CS101"
        colour="#16DB93"
        replyCount={2}
        viewCount={10}
        voteCount={1}
        largerCards={false}
        isSeen={true}
        onPress={jest.fn()}
      />,
    );

    const isCard = (cls: string) => cls.includes("rounded-r-2xl");
    const unread = findCardClassForTitle(unreadScreen, "Unread recent", isCard);
    const read = findCardClassForTitle(readScreen, "Read recent", isCard);

    expect(unread.cardClass).toContain("bg-white");
    expect(unread.cardClass).toContain("dark:bg-[#333333]");
    expect(unread.titleClass).toContain("font-display-bold");

    expect(read.cardClass).toContain("bg-slate-200");
    expect(read.cardClass).toContain("dark:bg-neutral-800");
    expect(read.titleClass).toContain("font-display-medium");

    await unreadScreen.unmount();
    await readScreen.unmount();
  });

  test("SearchModal distinguishes unread and read thread rows", async () => {
    mockSearchResults = [
      makeThreadRow({ id: 10, number: 10, title: "Unread hit", isSeen: false }),
      makeThreadRow({ id: 11, number: 11, title: "Read hit", isSeen: true }),
    ];

    const screen = await render(
      <SearchModal courseId={101} onClose={jest.fn()} />,
    );
    const isRow = (cls: string) => cls.includes("border-b");

    const unread = findCardClassForTitle(screen, "Unread hit", isRow);
    const read = findCardClassForTitle(screen, "Read hit", isRow);

    expect(unread.cardClass).toContain("bg-white");
    expect(unread.cardClass).toContain("dark:bg-neutral-800/50");
    expect(unread.titleClass).toContain("font-display-bold");

    expect(read.cardClass).toContain("bg-neutral-100/70");
    expect(read.cardClass).toContain("dark:bg-neutral-900");
    expect(read.titleClass).not.toContain("font-display-bold");

    await screen.unmount();
  });
});
