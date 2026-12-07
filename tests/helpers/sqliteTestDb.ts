import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { drizzle } from "drizzle-orm/expo-sqlite/async";
import type { Db } from "@/src/providers/dbProvider";

interface JournalFile {
  entries: Array<{ idx: number; when: number; tag: string }>;
}

/**
 * Applies all Drizzle SQL migrations from `drizzle/meta/_journal.json` in order.
 */
export function applyAllMigrations(sqliteDb: DatabaseSync): void {
  const drizzleDir = path.resolve(__dirname, "../../drizzle");
  const journal = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, "meta/_journal.json"), "utf8"),
  ) as JournalFile;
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

export interface NodeDrizzleDbOptions {
  onExecute?: (sqlText: string, params: unknown[]) => void | Promise<void>;
}

/**
 * Creates a real in-memory `node:sqlite` database migrated with `drizzle/*.sql`,
 * wrapped in an `expo-sqlite` async-compatible adapter for Drizzle `Db`.
 */
export function createNodeDrizzleDb(options: NodeDrizzleDbOptions = {}): {
  db: Db;
  sqliteDb: DatabaseSync;
} {
  const sqliteDb = new DatabaseSync(":memory:");
  applyAllMigrations(sqliteDb);

  const expoCompatClient = {
    async prepareAsync(sqlText: string) {
      const stmt = sqliteDb.prepare(sqlText);
      return {
        async executeAsync(params: SQLInputValue[] = []) {
          if (options.onExecute) {
            await options.onExecute(sqlText, params);
          }
          const isSelect =
            /^\s*(select|with|pragma)/i.test(sqlText) ||
            /\breturning\b/i.test(sqlText);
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
        async executeForRawResultAsync(params: SQLInputValue[] = []) {
          const rows = stmt
            .all(...params)
            .map((r) => Object.values(r as Record<string, unknown>));
          return {
            getAllAsync: async () => rows,
            getFirstAsync: async () => rows[0] ?? null,
          };
        },
        async finalizeAsync() {},
      };
    },
  };

  const db = drizzle(expoCompatClient as never) as unknown as Db;
  return { db, sqliteDb };
}
