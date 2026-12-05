const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
const { loadTsModule } = require("./helpers/loadTsModule.cjs");

function applyAllMigrations(sqliteDb) {
  const drizzleDir = path.resolve(__dirname, "../drizzle");
  const journal = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, "meta/_journal.json"), "utf8"),
  );
  for (const entry of journal.entries) {
    const sqlText = fs.readFileSync(
      path.join(drizzleDir, `${entry.tag}.sql`),
      "utf8",
    );
    for (const stmt of sqlText.split("--> statement-breakpoint")) {
      if (stmt.trim()) {
        sqliteDb.exec(stmt);
      }
    }
  }
}

async function createNodeDrizzleDb() {
  const sqliteDb = new DatabaseSync(":memory:");
  applyAllMigrations(sqliteDb);

  const drizzleRoot = path.resolve(__dirname, "../node_modules/drizzle-orm");
  const { drizzle } = await import(
    pathToFileURL(path.join(drizzleRoot, "expo-sqlite/async/driver.js")).href
  );

  // Thin expo-sqlite async adapter backed by real node:sqlite
  const expoCompatClient = {
    async prepareAsync(sqlText) {
      const stmt = sqliteDb.prepare(sqlText);
      return {
        async executeAsync(params = []) {
          const isSelect = /^\s*(select|with|pragma)/i.test(sqlText);
          if (isSelect) {
            const rows = stmt.all(...params);
            return {
              getAllAsync: async () => rows,
              getFirstAsync: async () => rows[0] ?? null,
              changes: 0,
              lastInsertRowId: 0,
            };
          }
          const res = stmt.run(...params);
          return {
            getAllAsync: async () => [],
            getFirstAsync: async () => null,
            changes: Number(res.changes ?? 0),
            lastInsertRowId: Number(res.lastInsertRowid ?? 0),
          };
        },
        async executeForRawResultAsync(params = []) {
          const rows = stmt.all(...params).map((r) => Object.values(r));
          return {
            getAllAsync: async () => rows,
            getFirstAsync: async () => rows[0] ?? null,
          };
        },
        async finalizeAsync() {},
      };
    },
  };

  const db = drizzle(expoCompatClient);
  return { db, sqliteDb };
}

function makeThreadDetailResponse(
  courseId,
  number,
  id = courseId * 1000 + number,
) {
  return {
    thread: {
      id,
      user_id: 1,
      course_id: courseId,
      original_id: null,
      editor_id: null,
      accepted_id: null,
      duplicate_id: null,
      number,
      type: "question",
      title: `Thread #${number}`,
      content: `<document version="2.0"><paragraph>Body ${number}</paragraph></document>`,
      document: `Body ${number}`,
      category: "General",
      subcategory: "",
      subsubcategory: "",
      flag_count: 0,
      star_count: 0,
      view_count: 1,
      unique_view_count: 1,
      vote_count: 0,
      reply_count: 0,
      unresolved_count: 0,
      is_locked: false,
      is_pinned: false,
      is_private: false,
      is_endorsed: false,
      is_answered: false,
      is_student_answered: false,
      is_staff_answered: false,
      is_archived: false,
      is_anonymous: false,
      is_megathread: false,
      anonymous_comments: false,
      approved_status: "approved",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: null,
      deleted_at: null,
      pinned_at: null,
      anonymous_id: null,
      vote: 0,
      is_seen: true,
      is_starred: false,
      is_watched: null,
      glanced_at: null,
      new_reply_count: 0,
      duplicate_title: null,
      answers: [],
      comments: [],
    },
    users: [{ id: 1, name: "Alice", avatar: null }],
  };
}

function loadStoreModule() {
  const dbSchema = loadTsModule("src/db/schema.ts");
  const apiSchema = loadTsModule("src/lib/schema.ts");
  const xmlStore = loadTsModule("src/lib/threadDetailStore.ts");
  const dbStore = loadTsModule("src/lib/effect/threadDetailDb.ts", {
    "@/src/db/schema": dbSchema,
    "@/src/lib/schema": apiSchema,
    "@/src/lib/threadDetailStore": xmlStore,
  });
  const store = { ...xmlStore, ...dbStore };
  return { store, dbSchema };
}

test("opening 150 threads caps thread_details at LRU limit (100) and touch promotes older rows", async () => {
  const { db, sqliteDb } = await createNodeDrizzleDb();
  const { store } = loadStoreModule();

  // Insert 150 threads with strictly increasing timestamps
  for (let i = 1; i <= 150; i++) {
    await store.upsertThreadDetailInDb(
      db,
      101,
      i,
      makeThreadDetailResponse(101, i, 1000 + i),
      { now: 1_000_000 + i * 10 },
    );
  }

  const countAfter150 = sqliteDb
    .prepare("SELECT COUNT(*) as count FROM thread_details")
    .get().count;
  assert.equal(countAfter150, store.MAX_CACHED_THREAD_DETAILS);

  // Oldest 50 threads (1..50) were evicted; threads 51..150 remain
  assert.equal(await store.getCachedThreadDetailFromDb(db, 101, 1), null);
  assert.equal(await store.getCachedThreadDetailFromDb(db, 101, 50), null);

  // Touch thread 51 (currently oldest survivor) to promote it to most-recently-used
  const hit51 = await store.getCachedThreadDetailFromDb(db, 101, 51, {
    now: 2_000_000,
  });
  assert.ok(hit51);
  assert.equal(hit51.thread.number, 51);

  // Insert thread 151 -> thread 52 should be evicted, while promoted thread 51 survives
  await store.upsertThreadDetailInDb(
    db,
    101,
    151,
    makeThreadDetailResponse(101, 151, 1151),
    { now: 2_000_100 },
  );

  assert.equal(
    sqliteDb.prepare("SELECT COUNT(*) as count FROM thread_details").get()
      .count,
    100,
  );
  assert.equal(await store.getCachedThreadDetailFromDb(db, 101, 52), null);
  assert.ok(
    await store.getCachedThreadDetailFromDb(db, 101, 51, { touch: false }),
  );
  assert.ok(
    await store.getCachedThreadDetailFromDb(db, 101, 151, { touch: false }),
  );

  // Clear wipes all rows and in-memory XML LRU
  store.cacheParsedXml(101, 51, "main", { name: "document", children: [] });
  assert.equal(store.getParsedXmlCacheSize(), 1);
  await store.clearThreadDetailsCache(db);
  assert.equal(
    sqliteDb.prepare("SELECT COUNT(*) as count FROM thread_details").get()
      .count,
    0,
  );
  assert.equal(store.getParsedXmlCacheSize(), 0);
});

test("in-memory XML LRU cache bounds to 20 threads and promotes accessed entries", () => {
  const { store } = loadStoreModule();
  store.clearParsedXmlCache();

  for (let i = 1; i <= 25; i++) {
    store.cacheParsedXml(101, i, "main", { name: `doc-${i}`, children: [] });
  }
  assert.equal(store.getParsedXmlCacheSize(), store.MAX_CACHED_XML_THREADS);
  assert.equal(store.getCachedParsedXml(101, 1, "main"), null);
  assert.equal(store.getCachedParsedXml(101, 5, "main"), null);

  // Access thread 6 (oldest remaining) to promote it
  assert.deepEqual(store.getCachedParsedXml(101, 6, "main"), {
    name: "doc-6",
    children: [],
  });

  // Insert thread 26 -> thread 7 should be evicted while promoted thread 6 survives
  store.cacheParsedXml(101, 26, "main", { name: "doc-26", children: [] });
  assert.equal(store.getCachedParsedXml(101, 7, "main"), null);
  assert.ok(store.getCachedParsedXml(101, 6, "main"));
});

test("storage.ts creates zero threadCache MMKV instances and memoizes courses & roles in memory", async () => {
  const createdIds = [];
  const getStringCalls = [];
  const kvMaps = new Map();

  function makeFakeMmkv(id) {
    createdIds.push(id);
    const map = new Map();
    kvMaps.set(id, map);
    return {
      getString: (k) => {
        getStringCalls.push(`${id}:${k}`);
        return map.get(k);
      },
      set: (k, v) => map.set(k, v),
      remove: (k) => map.delete(k),
      clearAll: () => map.clear(),
      getNumber: (k) => map.get(k),
      getBoolean: (k) => map.get(k),
    };
  }

  const apiSchema = loadTsModule("src/lib/schema.ts");
  const storage = loadTsModule("src/lib/storage.ts", {
    "@/src/lib/schema": apiSchema,
    "expo-crypto": { getRandomBytes: () => new Uint8Array(16) },
    "expo-secure-store": {
      AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
      getItemAsync: async () => "00112233445566778899aabbccddeeff",
      setItemAsync: async () => {},
      deleteItemAsync: async () => {},
    },
    "react-native-mmkv": {
      createMMKV: ({ id }) => makeFakeMmkv(id),
    },
  });

  await storage.initStorage();
  assert.equal(createdIds.includes("threadCache"), false);
  assert.deepEqual(createdIds.sort(), [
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
  kvMaps.get("courseCache").set("courses", JSON.stringify([sampleCourse]));
  kvMaps
    .get("courseCache")
    .set("course_roles", JSON.stringify({ 101: "staff" }));

  getStringCalls.length = 0;
  assert.equal(storage.getCachedCourse(101)?.code, "CS101");
  assert.equal(storage.getCachedCourse(101)?.code, "CS101");
  assert.equal(storage.getCachedCourses()?.length, 1);
  assert.equal(storage.getCachedCourseRole(101), "staff");
  assert.equal(storage.getCachedCourseRole(101), "staff");

  // Only 1 MMKV read for courses and 1 for course_roles across all repeated calls
  assert.deepEqual(getStringCalls, [
    "courseCache:courses",
    "courseCache:course_roles",
  ]);

  // Write invalidates & updates memoized cache with zero extra MMKV reads
  storage.cacheCourseRoles({ 101: "student" });
  assert.equal(storage.getCachedCourseRole(101), "student");
  assert.equal(getStringCalls.length, 2);

  // Clear invalidates memoized cache
  storage.clearCourseCache();
  assert.equal(storage.getCachedCourses(), null);
  assert.equal(storage.getCachedCourse(101), null);
  assert.equal(storage.getCachedCourseRole(101), null);
});

test("SQL EXISTS query keeps opened hidden threads and drops unopened ghost threads", async () => {
  const { db, sqliteDb } = await createNodeDrizzleDb();
  const { store, dbSchema } = loadStoreModule();
  const { and, desc, eq, exists, or, sql } = require("drizzle-orm");
  const { threadsTable, threadDetailsTable } = dbSchema;

  const insertThread = sqliteDb.prepare(`
    INSERT INTO threads (id, course_id, title, number, user_id, type, content, created_at, is_hidden)
    VALUES (?, ?, ?, ?, 1, 'question', '<document/>', '2026-01-01T00:00:00Z', ?)
  `);
  insertThread.run(1, 101, "Visible thread", 1, 0);
  insertThread.run(2, 101, "Hidden opened thread", 2, 1);
  insertThread.run(3, 101, "Hidden ghost thread", 3, 1);

  // Only thread #2 has a cached detail row
  await store.upsertThreadDetailInDb(
    db,
    101,
    2,
    makeThreadDetailResponse(101, 2, 2),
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

  assert.deepEqual(
    visibleRows.map((r) => r.number),
    [2, 1],
  );
});
