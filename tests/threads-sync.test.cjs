const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Effect } = require("effect");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { loadTsModule } = require("./helpers/loadTsModule.cjs");

test("useThreadsSync triggers fresh API sync and resets pagination when category or course changes", async () => {
  const syncCalls = [];
  let nextResult = { threadCount: 0, nextOffset: 0, endOfPages: true };

  const fakeRuntime = {
    runFork: (program) => Effect.runFork(program),
  };
  const utils = loadTsModule("src/lib/utils.ts");
  const { useThreadsSync } = loadTsModule(
    "src/hooks/threads/useThreadsSync.ts",
    {
      react: React,
      "@/src/lib/utils": utils,
      "@/src/lib/effect/runtime": { useAppRuntime: () => fakeRuntime },
      "@/src/lib/widgets": { refreshAndroidWidgets: () => {} },
      "@/src/lib/threads": {
        syncPageProgram: (courseId, category, offset) => {
          syncCalls.push({ courseId, category, offset });
          return Effect.succeed(nextResult);
        },
      },
    },
  );

  let latest;
  function Harness({ courseId, category }) {
    latest = useThreadsSync(courseId, category);
    return null;
  }

  let renderer;
  try {
    // First mount hits endOfPages on General
    await act(async () => {
      renderer = create(
        React.createElement(Harness, { courseId: 101, category: "General" }),
      );
      await new Promise((r) => setTimeout(r, 20));
    });

    assert.equal(syncCalls.length, 1);
    assert.deepEqual(syncCalls[0], {
      courseId: 101,
      category: "General",
      offset: 0,
    });
    assert.equal(latest.endOfPages, true);

    // Switch category -> resets offset to 0, resets endOfPages, triggers fresh sync
    nextResult = { threadCount: 25, nextOffset: 100, endOfPages: false };
    await act(async () => {
      renderer.update(
        React.createElement(Harness, {
          courseId: 101,
          category: "Assignments",
        }),
      );
      await new Promise((r) => setTimeout(r, 20));
    });

    assert.equal(syncCalls.length, 2);
    assert.deepEqual(syncCalls[1], {
      courseId: 101,
      category: "Assignments",
      offset: 0,
    });
    assert.equal(latest.endOfPages, false);

    // Paginate -> uses offset 100
    await act(async () => {
      latest.fetchMore();
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(syncCalls.length, 3);
    assert.equal(syncCalls[2].offset, 100);
    assert.equal(syncCalls[2].category, "Assignments");

    // Switch course -> resets offset back to 0 and syncs new course
    await act(async () => {
      renderer.update(
        React.createElement(Harness, { courseId: 202, category: undefined }),
      );
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(syncCalls.length, 4);
    assert.deepEqual(syncCalls[3], {
      courseId: 202,
      category: undefined,
      offset: 0,
    });
  } finally {
    if (renderer) {
      act(() => renderer.unmount());
    }
  }
});
