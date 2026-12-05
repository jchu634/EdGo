const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const ROOTS = ["app", "src"];
const ALLOWED_WRITERS = new Set([
  "src/lib/effect/threadStore.ts",
  "src/lib/effect/threadDetailDb.ts",
]);
const WRITE_PATTERN =
  /\.(insert|update|delete)\(\s*(threadsTable|threadDetailsTable)\b|\b(INSERT\s+(OR\s+\w+\s+)?INTO|UPDATE|DELETE\s+FROM)\s+["`]?(threads|thread_details)\b/i;

function listSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

test("only ThreadStore writes to the threads / thread_details tables", () => {
  const offenders = [];
  for (const root of ROOTS) {
    for (const file of listSourceFiles(root)) {
      const rel = path.relative(process.cwd(), file).split(path.sep).join("/");
      if (ALLOWED_WRITERS.has(rel)) continue;
      if (WRITE_PATTERN.test(fs.readFileSync(file, "utf8"))) {
        offenders.push(rel);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test("threadDetailDb is imported only by ThreadStore", () => {
  const offenders = [];
  for (const root of ROOTS) {
    for (const file of listSourceFiles(root)) {
      const rel = path.relative(process.cwd(), file).split(path.sep).join("/");
      if (rel === "src/lib/effect/threadStore.ts") continue;
      if (/threadDetailDb["']/.test(fs.readFileSync(file, "utf8"))) {
        offenders.push(rel);
      }
    }
  }
  assert.deepEqual(offenders, []);
});
