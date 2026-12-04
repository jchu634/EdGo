const fs = require("node:fs");
const { registerHooks } = require("node:module");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { fileURLToPath, pathToFileURL } = require("node:url");
const ts = require("typescript");

let hooksRegistered = false;

function registerEffectTestHooks() {
  if (hooksRegistered) return;
  hooksRegistered = true;

  const nativeStubs = new Map([
    [
      "expo-secure-store",
      "export const getItemAsync = async () => null; export const setItemAsync = async () => {}; export const deleteItemAsync = async () => {}; export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 0;",
    ],
    [
      "react-native-mmkv",
      "export const createMMKV = () => ({ getString: () => undefined, getNumber: () => undefined, getBoolean: () => undefined, set: () => {}, remove: () => {}, clearAll: () => {}, contains: () => false });",
    ],
    ["expo-crypto", "export const getRandomBytes = (n) => new Uint8Array(n);"],
    [
      "react-native",
      'export const Platform = { OS: "ios" }; export const ActivityIndicator = "ActivityIndicator"; export const View = "View";',
    ],
    [
      "expo-sqlite",
      "export const openDatabaseSync = () => ({ execSync: () => {} });",
    ],
    ["expo-drizzle-studio-plugin", "export const useDrizzleStudio = () => {};"],
    ["react-native-turboxml", "export const parseXml = async () => null;"],
    ["expo", "export const requireOptionalNativeModule = () => null;"],
    [
      "expo-modules-core",
      "export const requireOptionalNativeModule = () => null;",
    ],
    [
      "drizzle-orm/expo-sqlite/async",
      "export const drizzle = () => ({}); export const useLiveQuery = () => ({ data: [] });",
    ],
    [
      "drizzle-orm/expo-sqlite/async/migrator",
      "export const migrate = async () => {};",
    ],
    [
      "@/drizzle/migrations",
      "export default { journal: { entries: [] }, migrations: {} };",
    ],
  ]);

  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (nativeStubs.has(specifier)) {
        return { url: `edgo-stub:${specifier}`, shortCircuit: true };
      }
      if (specifier.startsWith("@/")) {
        const base = path.resolve(specifier.slice(2));
        for (const candidate of [
          `${base}.ts`,
          `${base}.tsx`,
          `${base}.js`,
          `${base}.cjs`,
          path.join(base, "index.ts"),
          path.join(base, "index.tsx"),
          path.join(base, "index.js"),
        ]) {
          if (fs.existsSync(candidate)) {
            return nextResolve(pathToFileURL(candidate).href, context);
          }
        }
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.startsWith("edgo-stub:")) {
        const key = url.slice("edgo-stub:".length);
        return {
          format: "module",
          source: nativeStubs.get(key) ?? "export default {};",
          shortCircuit: true,
        };
      }
      if (url.endsWith(".tsx")) {
        const filePath = fileURLToPath(url);
        const source = fs.readFileSync(filePath, "utf8");
        const output = ts.transpileModule(source, {
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
            jsx: ts.JsxEmit.ReactJSX,
          },
          fileName: filePath,
        }).outputText;
        return {
          format: "module",
          source: output,
          shortCircuit: true,
        };
      }
      return nextLoad(url, context);
    },
  });
}

function applyAllMigrations(sqliteDb) {
  const drizzleDir = path.resolve(__dirname, "../../drizzle");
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

async function createNodeDrizzleDb(options = {}) {
  const sqliteDb = new DatabaseSync(":memory:");
  applyAllMigrations(sqliteDb);

  const drizzleRoot = path.resolve(__dirname, "../../node_modules/drizzle-orm");
  const { drizzle } = await import(
    pathToFileURL(path.join(drizzleRoot, "expo-sqlite/async/driver.js")).href
  );

  const expoCompatClient = {
    async prepareAsync(sqlText) {
      const stmt = sqliteDb.prepare(sqlText);
      return {
        async executeAsync(params = []) {
          if (options.onExecute) {
            await options.onExecute(sqlText, params);
          }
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

module.exports = {
  createNodeDrizzleDb,
  registerEffectTestHooks,
};
