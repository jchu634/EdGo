const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");

function loadEditorHistory() {
  const filename = path.resolve("src/lib/editorHistory.ts");
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filename,
  }).outputText;

  const mod = { exports: {} };
  vm.runInNewContext(code, { exports: mod.exports, module: mod });
  return mod.exports;
}

test("editorHistory supports undo/redo across typing bursts and forced toolbar checkpoints", () => {
  const {
    createEditorHistory,
    pushEditorHistory,
    undoEditorHistory,
    redoEditorHistory,
  } = loadEditorHistory();

  let h = createEditorHistory("Hello");
  assert.equal(h.past.length, 0);
  assert.equal(h.future.length, 0);

  // Rapid single-char typing coalesces into one undo step
  h = pushEditorHistory(h, "Hello ", { now: 1000 });
  h = pushEditorHistory(h, "Hello w", { now: 1100 });
  h = pushEditorHistory(h, "Hello wo", { now: 1200 });
  h = pushEditorHistory(h, "Hello wor", { now: 1300 });
  assert.equal(h.present, "Hello wor");
  assert.deepEqual([...h.past], ["Hello"]);

  // Toolbar action forces an immediate checkpoint
  h = pushEditorHistory(h, "Hello **wor**", {
    forceCheckpoint: true,
    now: 1350,
  });
  assert.equal(h.present, "Hello **wor**");
  assert.deepEqual([...h.past], ["Hello", "Hello wor"]);

  // Undo reverts just the bold formatting first
  h = undoEditorHistory(h);
  assert.equal(h.present, "Hello wor");
  assert.deepEqual([...h.future], ["Hello **wor**"]);

  // Second undo returns to initial value
  h = undoEditorHistory(h);
  assert.equal(h.present, "Hello");
  assert.deepEqual([...h.future], ["Hello wor", "Hello **wor**"]);

  // Extra undo is a safe no-op
  const atStart = undoEditorHistory(h);
  assert.equal(atStart.present, "Hello");

  // Redo steps back forward
  h = redoEditorHistory(h);
  assert.equal(h.present, "Hello wor");
  h = redoEditorHistory(h);
  assert.equal(h.present, "Hello **wor**");
  assert.equal(h.future.length, 0);

  // New edit after undo clears redo stack
  h = undoEditorHistory(h);
  assert.equal(h.future.length, 1);
  h = pushEditorHistory(h, "Hello world", { now: 5000 });
  assert.equal(h.future.length, 0);
  assert.equal(h.present, "Hello world");
});
