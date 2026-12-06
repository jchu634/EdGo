import { fireEvent, render } from "@testing-library/react-native";

const mockRouter = {
  push: jest.fn(),
  dismissTo: jest.fn(),
};
let mockPathname = "/courses/101";

jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  usePathname: () => mockPathname,
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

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

jest.mock("@/src/hooks/search/useSearchSync", () => ({
  useSearchSync: () => ({ isSearching: false }),
}));

jest.mock("@/src/hooks/search/useSearchDbQuery", () => ({
  useSearchDbQuery: () => ({ searchResults: [] }),
}));

import SearchModal from "@/src/components/SearchModal";
import {
  getCourseSearchSnapshot,
  resetCourseSearchStore,
} from "@/src/lib/courseSearchStore";

describe("SearchModal", () => {
  beforeEach(() => {
    resetCourseSearchStore();
    mockPathname = "/courses/101";
    mockRouter.push.mockReset();
    mockRouter.dismissTo.mockReset();
  });

  test("pushes the course thread list on top of the current thread when submitting a search", async () => {
    mockPathname = "/courses/101/42";
    const onClose = jest.fn();

    const screen = await render(
      <SearchModal courseId={101} onClose={onClose} />,
    );
    const input = screen.getByPlaceholderText("Search threads...");

    await fireEvent.changeText(input, "midterm");
    await fireEvent(input, "submitEditing");

    expect(getCourseSearchSnapshot()).toEqual({
      searchQuery: "midterm",
      searchCourseId: 101,
      searchSort: "relevance",
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).toHaveBeenCalledWith("/courses/101");

    await screen.unmount();
  });

  test("stays on the course thread list without redundant navigation when already on /courses/:id", async () => {
    mockPathname = "/courses/101";
    const onClose = jest.fn();

    const screen = await render(
      <SearchModal courseId={101} onClose={onClose} />,
    );
    const input = screen.getByPlaceholderText("Search threads...");

    await fireEvent.changeText(input, "exam");
    await fireEvent.press(screen.getByLabelText("Submit search"));

    expect(getCourseSearchSnapshot().searchQuery).toBe("exam");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).not.toHaveBeenCalled();

    await screen.unmount();
  });

  test("does not navigate when submitting an empty query from inside a thread", async () => {
    mockPathname = "/courses/101/42";
    const onClose = jest.fn();

    const screen = await render(
      <SearchModal courseId={101} onClose={onClose} />,
    );
    const input = screen.getByPlaceholderText("Search threads...");

    await fireEvent(input, "submitEditing");

    expect(getCourseSearchSnapshot().searchQuery).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).not.toHaveBeenCalled();

    await screen.unmount();
  });
});
