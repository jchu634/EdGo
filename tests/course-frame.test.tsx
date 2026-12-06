import { act, render } from "@testing-library/react-native";
import React from "react";

interface MockGestureHandlers {
  onBegin?: () => void;
  onUpdate?: (event: { translationX: number }) => void;
  onFinalize?: (event: Record<string, unknown>, success: boolean) => void;
  enabled?: boolean;
}

const mockLayout = {
  courseId: 1 as number | null,
  isWide: true,
  isFullscreen: false,
};
const mockCounts = {
  sidebar: 0,
  sidebarMounts: 0,
  navigatorMounts: 0,
  commits: 0,
};
const mockGestures: MockGestureHandlers[] = [];
const mockScheduled: Array<() => void> = [];

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ left: 12, bottom: 16, top: 0, right: 0 }),
}));

jest.mock("@/src/providers/courseLayoutProvider", () => ({
  useCourseLayout: () => mockLayout,
}));

jest.mock("@/src/components/CourseThreadList", () => {
  const ReactMod = require("react");
  return {
    __esModule: true,
    default: function MockSidebar() {
      mockCounts.sidebar++;
      ReactMod.useEffect(() => {
        mockCounts.sidebarMounts++;
      }, []);
      return ReactMod.createElement("Sidebar");
    },
  };
});

jest.mock("react-native-gesture-handler", () => ({
  GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  Gesture: {
    Pan: () => {
      const handlers: MockGestureHandlers = {};
      const gesture: Record<string, unknown> = {};
      for (const name of ["onBegin", "onUpdate", "onFinalize"] as const) {
        gesture[name] = (handler: never) => {
          handlers[name] = handler;
          return gesture;
        };
      }
      gesture.enabled = (enabled: boolean) => {
        handlers.enabled = enabled;
        return gesture;
      };
      for (const name of ["minDistance", "maxPointers"]) {
        gesture[name] = () => gesture;
      }
      mockGestures.push(handlers);
      return gesture;
    },
  },
}));

jest.mock("react-native-reanimated", () => {
  const ReactMod = require("react");
  return {
    __esModule: true,
    default: { View: "AnimatedView" },
    useSharedValue: (initial: number) =>
      ReactMod.useState(() => {
        let value = initial;
        return {
          get: () => value,
          set: (next: number) => {
            value = next;
          },
        };
      })[0],
    useAnimatedStyle: (read: () => { width: string }) => ({ read }),
  };
});

jest.mock("react-native-worklets", () => ({
  scheduleOnRN: (
    callback: (...args: unknown[]) => void,
    ...args: unknown[]
  ) => {
    mockScheduled.push(() => callback(...args));
  },
}));

import CourseFrame from "@/src/components/CourseFrame";

function Navigator() {
  React.useEffect(() => {
    mockCounts.navigatorMounts++;
  }, []);
  return React.createElement("Navigator");
}

const SIDEBAR_PANE_CLASS =
  "border-r border-gray-200 bg-white dark:border-neutral-700 dark:bg-black";

async function createFixture() {
  mockLayout.courseId = 1;
  mockLayout.isWide = true;
  mockLayout.isFullscreen = false;
  mockCounts.sidebar = 0;
  mockCounts.sidebarMounts = 0;
  mockCounts.navigatorMounts = 0;
  mockCounts.commits = 0;
  mockGestures.length = 0;
  mockScheduled.length = 0;

  const children = React.createElement(Navigator);
  const header = React.createElement("Header");
  const floatingAction = React.createElement("FloatingAction");

  const renderElement = () => (
    <React.Profiler
      id="frame"
      onRender={() => {
        mockCounts.commits++;
      }}
    >
      <CourseFrame header={header} floatingAction={floatingAction}>
        {children}
      </CourseFrame>
    </React.Profiler>
  );

  const screen = await render(renderElement());
  const getRoot = () => {
    if (!screen.root) throw new Error("Expected CourseFrame root");
    return screen.root;
  };

  const divider = () => {
    const found = getRoot().queryAll(
      (node) => node.props.accessibilityRole === "adjustable",
      { includeSelf: true },
    );
    expect(found).toHaveLength(1);
    return found[0];
  };
  const measure = async (width: number) => {
    await act(async () => {
      const layoutView = getRoot().queryAll(
        (node) =>
          node.type === "View" && typeof node.props.onLayout === "function",
        { includeSelf: true },
      )[0];
      layoutView?.props.onLayout({ nativeEvent: { layout: { width } } });
    });
  };
  const begin = async () => {
    await act(async () => {
      const last = mockGestures.at(-1);
      if (last?.onBegin) last.onBegin();
      else divider().props.onPanResponderGrant?.();
    });
  };
  const move = async (dx: number) => {
    await act(async () => {
      const last = mockGestures.at(-1);
      if (last?.onUpdate) last.onUpdate({ translationX: dx });
      else divider().props.onPanResponderMove?.(null, { dx });
    });
  };
  const finish = async (success = true) => {
    await act(async () => {
      mockGestures.at(-1)?.onFinalize?.({}, success);
      while (mockScheduled.length) mockScheduled.shift()?.();
    });
  };
  const fraction = () => {
    const panes = getRoot().queryAll(
      (node) => node.props.className === SIDEBAR_PANE_CLASS,
      { includeSelf: true },
    );
    expect(panes.length).toBeGreaterThan(0);
    const styles = [panes[0].props.style].flat();
    const width = styles
      .map((style: { read?: () => { width?: string }; width?: string }) =>
        style?.read ? style.read().width : style?.width,
      )
      .find((value: string | undefined) => value !== undefined);
    return Math.round(Number.parseFloat(String(width)) * 1e10) / 1e12;
  };

  return {
    counts: mockCounts,
    layout: mockLayout,
    measure,
    begin,
    move,
    finish,
    fraction,
    divider,
    hasFloatingAction: () =>
      getRoot().queryAll((node) => node.type === "FloatingAction").length === 1,
    floatingActionInsideSidebar: () => {
      const sidebarPanes = getRoot().queryAll(
        (node) => node.props.className === SIDEBAR_PANE_CLASS,
      );
      return sidebarPanes.some(
        (pane) =>
          pane.queryAll((node) => node.type === "FloatingAction").length > 0,
      );
    },
    gestureEnabled: () => mockGestures.at(-1)?.enabled,
    update: () => screen.rerender(renderElement()),
    close: () => screen.unmount(),
  };
}

describe("CourseFrame", () => {
  test("120 resize updates do not reconcile the frame or sidebar", async () => {
    const f = await createFixture();
    try {
      await f.measure(1000);
      const before = { ...f.counts };
      await f.measure(900);
      await f.measure(1000);
      expect(f.counts.commits).toBe(before.commits);
      await f.begin();
      for (let i = 1; i <= 120; i++) await f.move(-i);
      expect(f.counts.commits - before.commits).toBe(0);
      expect(f.counts.sidebar - before.sidebar).toBe(0);
      expect(f.fraction()).toBe(0.28);
      await f.finish();
      expect(f.counts.commits - before.commits).toBe(1);
      expect(f.counts.sidebar - before.sidebar).toBe(0);
      expect(f.divider().props.accessibilityValue.now).toBe(28);
    } finally {
      await f.close();
    }
  });

  test("resize bounds, repeated drags, cancellation and accessibility share the live size", async () => {
    const f = await createFixture();
    try {
      await f.begin();
      await f.move(100);
      expect(f.fraction()).toBe(0.4);
      await f.finish();
      await f.measure(1000);
      await f.begin();
      await f.move(-1000);
      expect(f.fraction()).toBe(0.2);
      await f.finish(false);
      expect(f.divider().props.accessibilityValue.now).toBe(20);
      await act(async () => {
        f.divider().props.onAccessibilityAction({
          nativeEvent: { actionName: "increment" },
        });
      });
      expect(f.fraction()).toBe(0.25);
      await f.measure(800);
      await f.begin();
      await f.move(80);
      expect(f.fraction()).toBe(0.35);
      await f.move(1000);
      expect(f.fraction()).toBe(0.5);
      await f.finish();
      await act(async () => {
        f.divider().props.onAccessibilityAction({
          nativeEvent: { actionName: "increment" },
        });
      });
      expect(f.fraction()).toBe(0.5);
      await act(async () => {
        f.divider().props.onAccessibilityAction({
          nativeEvent: { actionName: "decrement" },
        });
      });
      expect(f.fraction()).toBe(0.45);
      expect(f.divider().props.accessibilityValue.now).toBe(45);
    } finally {
      await f.close();
    }
  });

  test("fullscreen and compact layouts preserve the navigator and resized pane", async () => {
    const f = await createFixture();
    try {
      await f.measure(1000);
      await f.begin();
      await f.move(-100);
      await f.finish();
      f.layout.isFullscreen = true;
      await f.update();
      expect(f.divider().props.style.display).toBe("none");
      expect(f.gestureEnabled()).toBe(false);
      expect(f.counts.sidebarMounts).toBe(1);
      expect(f.hasFloatingAction()).toBe(true);
      expect(f.floatingActionInsideSidebar()).toBe(false);
      f.layout.isFullscreen = false;
      await f.update();
      expect(f.gestureEnabled()).toBe(true);
      expect(f.divider().props.accessibilityValue.now).toBe(30);
      expect(f.fraction()).toBe(0.3);
      expect(f.hasFloatingAction()).toBe(true);
      expect(f.floatingActionInsideSidebar()).toBe(false);
      f.layout.isWide = false;
      await f.update();
      expect(f.divider().props.style.display).toBe("none");
      expect(f.gestureEnabled()).toBe(false);
      expect(f.hasFloatingAction()).toBe(false);
      f.layout.isWide = true;
      await f.update();
      expect(f.counts.navigatorMounts).toBe(1);
      expect(f.fraction()).toBe(0.3);
      expect(f.hasFloatingAction()).toBe(true);
      f.layout.courseId = null;
      await f.update();
      expect(f.hasFloatingAction()).toBe(false);
      f.layout.courseId = 2;
      await f.update();
      expect(f.hasFloatingAction()).toBe(true);
      expect(f.counts.sidebarMounts).toBe(3);
      expect(f.counts.navigatorMounts).toBe(1);
    } finally {
      await f.close();
    }
  });
});
