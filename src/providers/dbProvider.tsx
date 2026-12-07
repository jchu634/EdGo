import {
  drizzle,
  type ExpoSQLiteAsyncDatabase,
} from "drizzle-orm/expo-sqlite/async";
import { migrate } from "drizzle-orm/expo-sqlite/async/migrator";
import { useDrizzleStudio } from "expo-drizzle-studio-plugin";
import { openDatabaseSync, type SQLiteDatabase } from "expo-sqlite";
import type React from "react";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import migrations from "@/drizzle/migrations";
import {
  normalizeMigrations,
  reconcileLegacyMigrationNames,
  validateLegacyMigrationHistory,
} from "@/src/lib/migrations";

type Db = ExpoSQLiteAsyncDatabase;

export type { Db };

export const DbContext = createContext<Db | null>(null);

export function useDb() {
  const db = useContext(DbContext);
  if (!db) throw new Error("useDb must be used within DbProvider");
  return db;
}

export function useOptionalDb(): Db | null {
  return useContext(DbContext);
}

const SQLITE_PRAGMAS = "PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;";

function DrizzleStudioDevTools({ expoDb }: { expoDb: SQLiteDatabase }) {
  useDrizzleStudio(expoDb);
  return null;
}

export function DbProvider({ children }: { children: React.ReactNode }) {
  const expoDb = useMemo(() => {
    const connection = openDatabaseSync("edgo.db", {
      enableChangeListener: true,
    });
    connection.execSync(SQLITE_PRAGMAS);
    return connection;
  }, []);
  const db = useMemo(() => drizzle(expoDb), [expoDb]);

  const [migrationState, setMigrationState] = useState<{
    success: boolean;
    error?: Error;
  }>({ success: false });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const normalized = normalizeMigrations(migrations);
        await validateLegacyMigrationHistory(expoDb, normalized);
        await reconcileLegacyMigrationNames(expoDb, migrations, normalized);
        await migrate(db, { migrations: normalized });
        if (!cancelled) {
          setMigrationState({ success: true });
        }
      } catch (err) {
        if (!cancelled) {
          setMigrationState({
            success: false,
            error: err instanceof Error ? err : new Error(String(err)),
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [db, expoDb]);

  if (migrationState.error) {
    throw migrationState.error;
  }

  if (!migrationState.success) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <DbContext.Provider value={db}>
      {__DEV__ ? <DrizzleStudioDevTools expoDb={expoDb} /> : null}
      {children}
    </DbContext.Provider>
  );
}
