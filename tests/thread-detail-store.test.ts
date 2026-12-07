import { and, desc, eq, exists, or, sql } from "drizzle-orm";
import { Effect, Layer, type Schema } from "effect";
import { threadDetailsTable, threadsTable } from "@/src/db/schema";
import { makeTestSessionLayer } from "@/src/lib/effect/session";
import {
  makeThreadStoreLayer,
  ThreadStore,
} from "@/src/lib/effect/threadStore";
import type { ThreadDetailResponse } from "@/src/lib/schema";
import {
  cacheParsedXml,
  clearParsedXmlCache,
  getCachedParsedXml,
  getParsedXmlCacheSize,
  MAX_CACHED_XML_THREADS,
} from "@/src/lib/threadDetailStore";
import { createNodeDrizzleDb } from "@/tests/helpers/sqliteTestDb";

type ThreadDetailResponseT = Schema.Schema.Type<typeof ThreadDetailResponse>;

function makeThreadDetailResponse(
  courseId: number,
  number: number,
  id = courseId * 1000 + number,
): ThreadDetailResponseT {
  return {
    thread: {
      id,
      user_id: 1,
      number,
      type: "question",
      title: `Thread #${number}`,
      content: `<document version="2.0"><paragraph>Body ${number}</paragraph></document>`,
      document: `Body ${number}`,
      category: "General",
      subcategory: "",
      subsubcategory: "",
      star_count: 0,
      view_count: 1,
      unique_view_count: 1,
      vote_count: 0,
      reply_count: 0,
      is_pinned: false,
      is_answered: false,
      is_student_answered: false,
      is_staff_answered: false,
      is_anonymous: false,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: null,
      vote: 0,
      is_seen: true,
      is_starred: false,
      answers: [],
      comments: [],
    },
    users: [{ id: 1, name: "Alice", avatar: null }],
  };
}

describe("thread_details LRU & XML cache", () => {
  beforeEach(() => {
    clearParsedXmlCache();
  });

  test("opening 150 threads caps thread_details at LRU limit (100) and touch promotes older rows", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({
      apiKey: "test-token",
    });
    const storeLayer = makeThreadStoreLayer(db).pipe(
      Layer.provide(sessionLayer),
    );
    const run = <A, E>(eff: Effect.Effect<A, E, ThreadStore>) =>
      Effect.runPromise(eff.pipe(Effect.provide(storeLayer)));

    // Insert 150 threads with strictly increasing timestamps
    for (let i = 1; i <= 150; i++) {
      await run(
        ThreadStore.use((store) =>
          store.upsertThreadDetail(
            101,
            i,
            makeThreadDetailResponse(101, i, 1000 + i),
            { now: 1_000_000 + i * 10 },
          ),
        ),
      );
    }

    const countRow = sqliteDb
      .prepare("SELECT COUNT(*) as count FROM thread_details")
      .get() as { count: number };
    expect(countRow.count).toBe(100);

    // Oldest 50 threads (1..50) were evicted; threads 51..150 remain
    expect(
      await run(ThreadStore.use((s) => s.getCachedThreadDetail(101, 1))),
    ).toBeNull();
    expect(
      await run(ThreadStore.use((s) => s.getCachedThreadDetail(101, 50))),
    ).toBeNull();

    // Touch thread 51 (currently oldest survivor) to promote it to most-recently-used
    const hit51 = await run(
      ThreadStore.use((s) =>
        s.getCachedThreadDetail(101, 51, { now: 2_000_000 }),
      ),
    );
    expect(hit51?.thread.number).toBe(51);

    // Insert thread 151 -> thread 52 should be evicted, while promoted thread 51 survives
    await run(
      ThreadStore.use((s) =>
        s.upsertThreadDetail(
          101,
          151,
          makeThreadDetailResponse(101, 151, 1151),
          { now: 2_000_100 },
        ),
      ),
    );

    expect(
      (
        sqliteDb
          .prepare("SELECT COUNT(*) as count FROM thread_details")
          .get() as { count: number }
      ).count,
    ).toBe(100);
    expect(
      await run(ThreadStore.use((s) => s.getCachedThreadDetail(101, 52))),
    ).toBeNull();
    expect(
      await run(
        ThreadStore.use((s) =>
          s.getCachedThreadDetail(101, 51, { touch: false }),
        ),
      ),
    ).not.toBeNull();
    expect(
      await run(
        ThreadStore.use((s) =>
          s.getCachedThreadDetail(101, 151, { touch: false }),
        ),
      ),
    ).not.toBeNull();

    // Clear wipes all rows and in-memory XML LRU
    cacheParsedXml(101, 51, "main", {
      type: "element",
      tag: "document",
      attrs: {},
      children: [],
    });
    expect(getParsedXmlCacheSize()).toBe(1);
    await run(ThreadStore.use((s) => s.clearThreadDetails()));
    expect(
      (
        sqliteDb
          .prepare("SELECT COUNT(*) as count FROM thread_details")
          .get() as { count: number }
      ).count,
    ).toBe(0);
    expect(getParsedXmlCacheSize()).toBe(0);
  });

  test("in-memory XML LRU cache bounds to 20 threads and promotes accessed entries", () => {
    for (let i = 1; i <= 25; i++) {
      cacheParsedXml(101, i, "main", {
        type: "element",
        tag: `doc-${i}`,
        attrs: {},
        children: [],
      });
    }
    expect(getParsedXmlCacheSize()).toBe(MAX_CACHED_XML_THREADS);
    expect(getCachedParsedXml(101, 1, "main")).toBeNull();
    expect(getCachedParsedXml(101, 5, "main")).toBeNull();

    // Access thread 6 (oldest remaining) to promote it
    expect(getCachedParsedXml(101, 6, "main")).toEqual({
      type: "element",
      tag: "doc-6",
      attrs: {},
      children: [],
    });

    // Insert thread 26 -> thread 7 should be evicted while promoted thread 6 survives
    cacheParsedXml(101, 26, "main", {
      type: "element",
      tag: "doc-26",
      attrs: {},
      children: [],
    });
    expect(getCachedParsedXml(101, 7, "main")).toBeNull();
    expect(getCachedParsedXml(101, 6, "main")).not.toBeNull();
  });

  test("storage.ts creates zero threadCache MMKV instances and memoizes courses & roles in memory", async () => {
    jest.resetModules();
    const createdIds: string[] = [];
    const getStringCalls: string[] = [];
    const kvMaps = new Map<string, Map<string, unknown>>();

    function makeFakeMmkv(id: string) {
      createdIds.push(id);
      const map = new Map<string, unknown>();
      kvMaps.set(id, map);
      return {
        getString: (k: string) => {
          getStringCalls.push(`${id}:${k}`);
          return map.get(k) as string | undefined;
        },
        set: (k: string, v: unknown) => map.set(k, v),
        remove: (k: string) => map.delete(k),
        clearAll: () => map.clear(),
        getNumber: (k: string) => map.get(k) as number | undefined,
        getBoolean: (k: string) => map.get(k) as boolean | undefined,
      };
    }

    let storage!: typeof import("@/src/lib/storage");
    jest.isolateModules(() => {
      const mmkv =
        require("react-native-mmkv") as typeof import("react-native-mmkv");
      (mmkv.createMMKV as jest.Mock).mockImplementation(
        ({ id }: { id: string }) => makeFakeMmkv(id),
      );
      const secureStore =
        require("expo-secure-store") as typeof import("expo-secure-store");
      (secureStore.getItemAsync as jest.Mock).mockResolvedValue(
        "00112233445566778899aabbccddeeff",
      );
      storage =
        require("@/src/lib/storage") as typeof import("@/src/lib/storage");
    });
    await storage.initStorage();

    expect(createdIds).not.toContain("threadCache");
    expect([...createdIds].sort()).toEqual([
      "courseCache",
      "draftsStore",
      "settings",
    ]);

    const sampleCourse = {
      id: 101,
      code: "CS101",
      name: "Intro CS",
      year: "2026",
      session: "S1",
      status: "active",
      settings: {
        discussion: {
          sortable_feed: true,
          thread_numbers: true,
          readonly: false,
          categories: [{ name: "General", subcategories: [] }],
        },
        theme: {
          logo: "",
          background: "#ffffff",
          foreground: "#000000",
        },
        role_labels: {
          student: "Student",
          mentor: "Mentor",
          tutor: "Tutor",
          staff: "Staff",
          admin: "Admin",
        },
      },
    };

    // Seed raw MMKV directly to test cold read -> warm memoized reads
    kvMaps.get("courseCache")?.set("courses", JSON.stringify([sampleCourse]));
    kvMaps
      .get("courseCache")
      ?.set("course_roles", JSON.stringify({ 101: "staff" }));

    getStringCalls.length = 0;
    expect(storage.getCachedCourse(101)?.code).toBe("CS101");
    expect(storage.getCachedCourse(101)?.code).toBe("CS101");
    expect(storage.getCachedCourses()).toHaveLength(1);
    expect(storage.getCachedCourseRole(101)).toBe("staff");
    expect(storage.getCachedCourseRole(101)).toBe("staff");

    // Only 1 MMKV read for courses and 1 for course_roles across all repeated calls
    expect(getStringCalls).toEqual([
      "courseCache:courses",
      "courseCache:course_roles",
    ]);

    // Write invalidates & updates memoized cache with zero extra MMKV reads
    storage.cacheCourseRoles({ 101: "student" });
    expect(storage.getCachedCourseRole(101)).toBe("student");
    expect(getStringCalls).toHaveLength(2);

    // Clear invalidates memoized cache
    storage.clearCourseCache();
    expect(storage.getCachedCourses()).toBeNull();
    expect(storage.getCachedCourse(101)).toBeNull();
    expect(storage.getCachedCourseRole(101)).toBeNull();
  });

  test("SQL EXISTS query keeps opened hidden threads and drops unopened ghost threads", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({
      apiKey: "test-token",
    });
    const storeLayer = makeThreadStoreLayer(db).pipe(
      Layer.provide(sessionLayer),
    );

    const insertThread = sqliteDb.prepare(`
      INSERT INTO threads (id, course_id, title, number, user_id, type, content, created_at, is_hidden)
      VALUES (?, ?, ?, ?, 1, 'question', '<document/>', '2026-01-01T00:00:00Z', ?)
    `);
    insertThread.run(1, 101, "Visible thread", 1, 0);
    insertThread.run(2, 101, "Hidden opened thread", 2, 1);
    insertThread.run(3, 101, "Hidden ghost thread", 3, 1);

    // Only thread #2 has a cached detail row
    await Effect.runPromise(
      ThreadStore.use((s) =>
        s.upsertThreadDetail(101, 2, makeThreadDetailResponse(101, 2, 2)),
      ).pipe(Effect.provide(storeLayer)),
    );

    const visibleRows = await db
      .select()
      .from(threadsTable)
      .where(
        and(
          eq(threadsTable.courseId, 101),
          or(
            eq(threadsTable.isHidden, false),
            exists(
              db
                .select({ one: sql`1` })
                .from(threadDetailsTable)
                .where(
                  and(
                    eq(threadDetailsTable.courseId, threadsTable.courseId),
                    eq(threadDetailsTable.threadNumber, threadsTable.number),
                  ),
                ),
            ),
          ),
        ),
      )
      .orderBy(desc(threadsTable.id));

    expect(visibleRows.map((r) => r.number)).toEqual([2, 1]);
  });
});
