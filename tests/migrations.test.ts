import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readMigrationsFromRecord } from "drizzle-orm/migrator.utils";
import { runAsyncProgram } from "drizzle-orm/runtime/async";
import { SQLiteDialect } from "drizzle-orm/sqlite-core/dialect";
import { migrate } from "drizzle-orm/up-migrations/sqlite-program";
import {
  type MigrationBundle,
  normalizeMigrations,
  reconcileLegacyMigrationNames,
  validateLegacyMigrationHistory,
} from "@/src/lib/migrations";

function loadRealBundle(): MigrationBundle & {
  journal: { entries: Array<{ idx: number; when: number; tag: string }> };
} {
  const drizzleDir = path.resolve(__dirname, "../drizzle");
  const journal = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, "meta/_journal.json"), "utf8"),
  ) as { entries: Array<{ idx: number; when: number; tag: string }> };
  const migrations: Record<string, string> = {};
  for (const entry of journal.entries) {
    const key = `m${String(entry.idx).padStart(4, "0")}`;
    migrations[key] = fs.readFileSync(
      path.join(drizzleDir, `${entry.tag}.sql`),
      "utf8",
    );
  }
  return { journal, migrations };
}

function createSqliteClient(sqliteDb: DatabaseSync) {
  return {
    async getAllAsync<T>(sqlText: string, params: SQLInputValue[] = []) {
      return sqliteDb.prepare(sqlText).all(...params) as T[];
    },
    async runAsync(sqlText: string, params: (string | number | null)[] = []) {
      return sqliteDb.prepare(sqlText).run(...params);
    },
  };
}

async function runDrizzleMigrate(
  sqliteDb: DatabaseSync,
  normalizedMigrations: Record<string, string>,
) {
  const dialect = new SQLiteDialect();
  const runner = {
    async execute(query: Parameters<SQLiteDialect["sqlToQuery"]>[0]) {
      const built = dialect.sqlToQuery(query);
      sqliteDb.prepare(built.sql).run(...(built.params as SQLInputValue[]));
    },
    async objects(query: Parameters<SQLiteDialect["sqlToQuery"]>[0]) {
      const built = dialect.sqlToQuery(query);
      return sqliteDb
        .prepare(built.sql)
        .all(...(built.params as SQLInputValue[])) as Record<string, unknown>[];
    },
    async atomically(queries: Parameters<SQLiteDialect["sqlToQuery"]>[0][]) {
      sqliteDb.exec("BEGIN");
      try {
        for (const query of queries) {
          const built = dialect.sqlToQuery(query);
          sqliteDb.prepare(built.sql).run(...(built.params as SQLInputValue[]));
        }
        sqliteDb.exec("COMMIT");
      } catch (err) {
        sqliteDb.exec("ROLLBACK");
        throw err;
      }
    },
  };

  const parsed = readMigrationsFromRecord(normalizedMigrations);
  await runAsyncProgram(() => migrate(parsed, runner as never));
}

describe("SQLite migrations", () => {
  test("applies all migrations cleanly on an empty database", async () => {
    const sqliteDb = new DatabaseSync(":memory:");
    const client = createSqliteClient(sqliteDb);
    const bundle = loadRealBundle();
    const normalized = normalizeMigrations(bundle);

    await validateLegacyMigrationHistory(client, normalized);
    await runDrizzleMigrate(sqliteDb, normalized);

    const rows = sqliteDb
      .prepare("SELECT id, name FROM __drizzle_migrations ORDER BY id ASC")
      .all() as Array<{ id: number; name: string }>;
    expect(rows).toHaveLength(bundle.journal.entries.length);
    expect(rows.map((r) => r.name)).toEqual(Object.keys(normalized).sort());
  });

  test("upgrades a legacy database 1-to-1 without replaying applied migrations", async () => {
    const sqliteDb = new DatabaseSync(":memory:");
    const client = createSqliteClient(sqliteDb);
    const bundle = loadRealBundle();
    const normalized = normalizeMigrations(bundle);

    sqliteDb.exec(`
      CREATE TABLE __drizzle_migrations (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at numeric
      );
    `);

    const insertLegacy = sqliteDb.prepare(
      "INSERT INTO __drizzle_migrations (id, hash, created_at) VALUES (?, '', ?)",
    );
    for (const entry of bundle.journal.entries) {
      const key = `m${String(entry.idx).padStart(4, "0")}`;
      const statements = bundle.migrations[key].split(
        "--> statement-breakpoint",
      );
      for (const stmt of statements) {
        if (stmt.trim()) {
          sqliteDb.exec(stmt);
        }
      }
      insertLegacy.run(entry.idx + 1, entry.when);
    }

    await validateLegacyMigrationHistory(client, normalized);
    await runDrizzleMigrate(sqliteDb, normalized);

    const rows = sqliteDb
      .prepare("SELECT id, name FROM __drizzle_migrations ORDER BY id ASC")
      .all() as Array<{ id: number; name: string }>;
    expect(rows).toHaveLength(bundle.journal.entries.length);
    expect(rows.map((r) => r.name)).toEqual(Object.keys(normalized).sort());
  });

  test("refuses legacy upgrade before running SQL when a row is unmatched", async () => {
    const sqliteDb = new DatabaseSync(":memory:");
    const client = createSqliteClient(sqliteDb);
    const bundle = loadRealBundle();
    const normalized = normalizeMigrations(bundle);

    sqliteDb.exec(`
      CREATE TABLE __drizzle_migrations (
        id INTEGER PRIMARY KEY,
        hash text NOT NULL,
        created_at numeric
      );
      INSERT INTO __drizzle_migrations (id, hash, created_at) VALUES (1, '', 9999999999999);
    `);

    await expect(
      validateLegacyMigrationHistory(client, normalized),
    ).rejects.toThrow(/unmatched row/i);

    const columns = sqliteDb
      .prepare("PRAGMA table_info(__drizzle_migrations)")
      .all() as Array<{ name: string }>;
    expect(columns.some((c) => c.name === "name")).toBe(false);
  });

  test("reconciles legacy m0000-style named rows without replaying migrations", async () => {
    const sqliteDb = new DatabaseSync(":memory:");
    const client = createSqliteClient(sqliteDb);
    const bundle = loadRealBundle();
    const normalized = normalizeMigrations(bundle);

    sqliteDb.exec(`
      CREATE TABLE __drizzle_migrations (
        id INTEGER PRIMARY KEY,
        hash TEXT NOT NULL,
        created_at numeric,
        name TEXT,
        applied_at TEXT
      );
    `);

    const insertLegacyNamed = sqliteDb.prepare(
      "INSERT INTO __drizzle_migrations (id, hash, created_at, name, applied_at) VALUES (?, '', NULL, ?, '2026-11-25T14:02:15.542Z')",
    );
    for (const entry of bundle.journal.entries) {
      const key = `m${String(entry.idx).padStart(4, "0")}`;
      const statements = bundle.migrations[key].split(
        "--> statement-breakpoint",
      );
      for (const stmt of statements) {
        if (stmt.trim()) {
          sqliteDb.exec(stmt);
        }
      }
      insertLegacyNamed.run(entry.idx + 1, key);
    }

    await validateLegacyMigrationHistory(client, normalized);
    await reconcileLegacyMigrationNames(client, bundle, normalized);
    await runDrizzleMigrate(sqliteDb, normalized);

    const rows = sqliteDb
      .prepare(
        "SELECT id, name, created_at FROM __drizzle_migrations ORDER BY id ASC",
      )
      .all() as Array<{ id: number; name: string; created_at: number | null }>;
    expect(rows).toHaveLength(bundle.journal.entries.length);
    expect(rows.map((r) => r.name)).toEqual(Object.keys(normalized).sort());
    expect(rows.every((r) => r.created_at !== null)).toBe(true);
  });
});
