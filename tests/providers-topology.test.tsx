import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import type React from "react";
import { Text, View } from "react-native";

const mockFontsState = {
  loaded: false,
  error: null as Error | null,
};

const mockStorageState = {
  initResolve: null as (() => void) | null,
  initCalls: 0,
  theme: "dark" as "system" | "light" | "dark",
  reconcileCalls: 0,
};

jest.mock("expo-font", () => ({
  useFonts: () => [mockFontsState.loaded, mockFontsState.error],
}));

jest.mock("expo-clipboard", () => ({
  setStringAsync: jest.fn(async () => {}),
}));

jest.mock("expo-linking", () => ({
  canOpenURL: jest.fn(async () => true),
  openURL: jest.fn(async () => {}),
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

jest.mock("@/src/providers/dbProvider", () => ({
  DbProvider: ({ children }: { children: React.ReactNode }) => {
    const ReactMod = require("react");
    const { View: RNView } = require("react-native");
    return ReactMod.createElement(
      RNView,
      { testID: "db-provider-wrapper" },
      children,
    );
  },
}));

jest.mock("@/src/lib/storage", () => ({
  initStorage: jest.fn(
    () =>
      new Promise<void>((resolve) => {
        mockStorageState.initCalls += 1;
        mockStorageState.initResolve = resolve;
      }),
  ),
  getThemePreference: jest.fn(() => mockStorageState.theme),
}));

jest.mock("@/src/lib/widgets", () => ({
  reconcileLastNotifiedTimestamp: jest.fn(() => {
    mockStorageState.reconcileCalls += 1;
  }),
}));

jest.mock("@/src/components/SearchModal", () => {
  const ReactMod = require("react");
  const { Text: RNText } = require("react-native");
  return {
    __esModule: true,
    default: ({ courseId }: { courseId: number }) =>
      ReactMod.createElement(
        RNText,
        { testID: "mock-search-modal" },
        `Search:${courseId}`,
      ),
  };
});

jest.mock("@/src/components/ImageViewer", () => {
  const ReactMod = require("react");
  const { Text: RNText } = require("react-native");
  return {
    __esModule: true,
    default: ({ image }: { image: { uri: string } }) =>
      ReactMod.createElement(
        RNText,
        { testID: "mock-image-viewer" },
        `Image:${image.uri}`,
      ),
  };
});

import * as Linking from "expo-linking";
import { Uniwind } from "uniwind";
import {
  clearCourseSearch,
  resetCourseSearchStore,
  setCourseSearchQuery,
  useSearchQuery,
} from "@/src/lib/courseSearchStore";
import { AppBootstrap } from "@/src/providers/appBootstrap";
import {
  ModalProvider,
  useDialog,
  useImageViewer,
  useLinkTextContext,
  useSearchModal,
} from "@/src/providers/modalProvider";

describe("AppBootstrap", () => {
  beforeEach(() => {
    mockFontsState.loaded = false;
    mockFontsState.error = null;
    mockStorageState.initResolve = null;
    mockStorageState.initCalls = 0;
    mockStorageState.theme = "dark";
    mockStorageState.reconcileCalls = 0;
    jest.clearAllMocks();
  });

  test("gates children on fonts + storage init, applies saved theme, and wraps DbProvider", async () => {
    const screen = await render(
      <AppBootstrap>
        <Text testID="app-content">Ready</Text>
      </AppBootstrap>,
    );

    // DbProvider mounts immediately so migrations run in parallel with fonts/storage
    expect(screen.getByTestId("db-provider-wrapper")).toBeTruthy();
    expect(screen.queryByTestId("app-content")).toBeNull();
    expect(mockStorageState.initCalls).toBe(1);

    // Resolve storage while fonts are still loading -> still gated
    await act(async () => {
      mockStorageState.initResolve?.();
    });
    expect(Uniwind.setTheme).toHaveBeenCalledWith("dark");
    expect(mockStorageState.reconcileCalls).toBe(1);
    expect(screen.queryByTestId("app-content")).toBeNull();

    // Fonts finish loading -> children mount
    mockFontsState.loaded = true;
    await screen.rerender(
      <AppBootstrap>
        <Text testID="app-content">Ready</Text>
      </AppBootstrap>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("app-content")).toBeTruthy();
    });

    await screen.unmount();
  });
});

describe("courseSearchStore", () => {
  beforeEach(() => {
    resetCourseSearchStore();
  });

  test("updates subscribers on setSearchQuery and clearSearch", async () => {
    let latest!: ReturnType<typeof useSearchQuery>;
    function SearchReader() {
      latest = useSearchQuery();
      return (
        <View>
          <Text testID="search-state">
            {`${latest.searchCourseId}:${latest.searchQuery}:${latest.searchSort}`}
          </Text>
        </View>
      );
    }

    const screen = await render(<SearchReader />);
    expect(screen.getByTestId("search-state").props.children).toBe(
      "null:null:relevance",
    );

    await act(async () => {
      setCourseSearchQuery(42, "midterm", "newest");
    });
    expect(screen.getByTestId("search-state").props.children).toBe(
      "42:midterm:newest",
    );

    await act(async () => {
      clearCourseSearch();
    });
    expect(screen.getByTestId("search-state").props.children).toBe(
      "null:null:newest",
    );

    await screen.unmount();
  });
});

describe("ModalProvider ActiveOverlay", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("keeps at most one overlay active at a time and handles dialog/link actions", async () => {
    let dialogApi!: ReturnType<typeof useDialog>;
    let linkApi!: ReturnType<typeof useLinkTextContext>;
    let searchApi!: ReturnType<typeof useSearchModal>;
    let imageApi!: ReturnType<typeof useImageViewer>;

    function Controls() {
      dialogApi = useDialog();
      linkApi = useLinkTextContext();
      searchApi = useSearchModal();
      imageApi = useImageViewer();
      return <Text>App</Text>;
    }

    const screen = await render(
      <ModalProvider>
        <Controls />
      </ModalProvider>,
    );

    // Open search modal
    await act(async () => {
      searchApi.openSearch(101);
    });
    expect(screen.getByTestId("mock-search-modal").props.children).toBe(
      "Search:101",
    );

    // Opening image viewer replaces search modal
    await act(async () => {
      imageApi.openImage({ uri: "https://example.com/a.png", aspectRatio: 1 });
    });
    expect(screen.queryByTestId("mock-search-modal")).toBeNull();
    expect(screen.getByTestId("mock-image-viewer").props.children).toBe(
      "Image:https://example.com/a.png",
    );

    // Opening link menu replaces image viewer and opens external URL
    await act(async () => {
      linkApi.showMenu("https://edstem.org/us");
    });
    expect(screen.queryByTestId("mock-image-viewer")).toBeNull();
    expect(screen.getByText("Link Options")).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Open Link"));
    });
    expect(Linking.openURL).toHaveBeenCalledWith("https://edstem.org/us");
    expect(screen.queryByText("Link Options")).toBeNull();

    // Opening confirm dialog and confirming fires callback and closes
    const onConfirm = jest.fn();
    await act(async () => {
      dialogApi.showDialog({
        title: "Delete draft?",
        confirmLabel: "Delete",
        onConfirm,
      });
    });
    expect(screen.getByText("Delete draft?")).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Delete"));
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Delete draft?")).toBeNull();

    await screen.unmount();
  });
});
