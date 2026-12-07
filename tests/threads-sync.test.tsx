import { act, renderHook, waitFor } from "@testing-library/react-native";
import { Effect } from "effect";
import { useThreadsSync } from "@/src/hooks/threads/useThreadsSync";
import { syncPageProgram } from "@/src/lib/threads";

const mockSyncCalls: Array<{
  courseId: number;
  category: string | undefined;
  offset: number;
}> = [];
let mockNextResult = { threadCount: 0, nextOffset: 0, endOfPages: true };

const mockRuntime = {
  runFork: jest.fn(),
};

jest.mock("@/src/lib/effect/runtime", () => ({
  useAppRuntime: () => mockRuntime,
}));

jest.mock("@/src/lib/widgets", () => ({
  refreshAndroidWidgets: jest.fn(),
}));

jest.mock("@/src/lib/threads", () => ({
  syncPageProgram: jest.fn(),
}));

describe("useThreadsSync", () => {
  beforeEach(() => {
    mockSyncCalls.length = 0;
    mockNextResult = { threadCount: 0, nextOffset: 0, endOfPages: true };
    mockRuntime.runFork.mockImplementation((program: Effect.Effect<unknown>) =>
      Effect.runFork(program),
    );
    (syncPageProgram as jest.Mock).mockImplementation(
      (courseId: number, category: string | undefined, offset: number) => {
        mockSyncCalls.push({ courseId, category, offset });
        return Effect.succeed(mockNextResult);
      },
    );
  });

  test("triggers fresh API sync and resets pagination when category or course changes", async () => {
    const { result, rerender, unmount } = await renderHook(
      ({ courseId, category }: { courseId: number; category?: string }) =>
        useThreadsSync(courseId, category),
      {
        initialProps: {
          courseId: 101,
          category: "General" as string | undefined,
        },
      },
    );

    // First mount hits endOfPages on General
    await waitFor(() => {
      expect(mockSyncCalls).toHaveLength(1);
      expect(result.current.endOfPages).toBe(true);
    });
    expect(mockSyncCalls[0]).toEqual({
      courseId: 101,
      category: "General",
      offset: 0,
    });

    // Switch category -> resets offset to 0, resets endOfPages, triggers fresh sync
    mockNextResult = { threadCount: 25, nextOffset: 100, endOfPages: false };
    await rerender({ courseId: 101, category: "Assignments" });

    await waitFor(() => {
      expect(mockSyncCalls).toHaveLength(2);
      expect(result.current.endOfPages).toBe(false);
    });
    expect(mockSyncCalls[1]).toEqual({
      courseId: 101,
      category: "Assignments",
      offset: 0,
    });

    // Paginate -> uses offset 100
    await act(async () => {
      result.current.fetchMore();
    });

    await waitFor(() => {
      expect(mockSyncCalls).toHaveLength(3);
    });
    expect(mockSyncCalls[2]).toEqual({
      courseId: 101,
      category: "Assignments",
      offset: 100,
    });

    // Switch course -> resets offset back to 0 and syncs new course
    await rerender({ courseId: 202, category: undefined });

    await waitFor(() => {
      expect(mockSyncCalls).toHaveLength(4);
    });
    expect(mockSyncCalls[3]).toEqual({
      courseId: 202,
      category: undefined,
      offset: 0,
    });

    await unmount();
  });
});
