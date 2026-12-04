const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");

function loadDraftsModule() {
  const filename = path.resolve("src/lib/drafts.ts");
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filename,
  }).outputText;

  const mod = { exports: {} };
  vm.runInNewContext(code, {
    exports: mod.exports,
    module: mod,
    console,
    require: (id) => {
      if (id === "@/src/lib/storage") {
        return {
          getDraftsStore: () => {
            throw new Error("MMKV unavailable in unit test");
          },
        };
      }
      return require(id);
    },
  });
  return mod.exports;
}

function createMemoryStore() {
  const map = new Map();
  return {
    getString: (k) => map.get(k),
    set: (k, v) => map.set(k, v),
    remove: (k) => map.delete(k),
    getAllKeys: () => Array.from(map.keys()),
    _map: map,
  };
}

test("saves, lists, sorts, and deletes drafts across courses and threads", () => {
  const drafts = loadDraftsModule();
  const store = createMemoryStore();
  drafts.setDraftsStoreForTesting(store);

  let notifications = 0;
  const unsub = drafts.subscribeDrafts(() => {
    notifications += 1;
  });

  const k1 = drafts.makeNewThreadDraftKey(101, "d1");
  const k2 = drafts.makeNewThreadDraftKey(101, "d2");
  const kEditThread = drafts.makeEditThreadDraftKey(101, 555);
  const kReply = drafts.makeNewCommentDraftKey(101, 555, 888);
  const kEditComment = drafts.makeEditCommentDraftKey(101, 555, 888);
  const kOtherCourse = drafts.makeNewThreadDraftKey(202, "d3");

  drafts.saveDraft({
    key: k1,
    kind: "new-thread",
    draftId: "d1",
    courseId: 101,
    threadType: "question",
    title: "First draft",
    category: "General",
    subcategory: "",
    subsubcategory: "",
    body: "Body 1",
    editorMode: "markdown",
    isPrivate: false,
    isAnonymous: false,
    isPinned: false,
    isMegathread: false,
    anonymousComments: false,
    updatedAt: 1000,
  });

  drafts.saveDraft({
    key: k2,
    kind: "new-thread",
    draftId: "d2",
    courseId: 101,
    threadType: "post",
    title: "Second draft",
    category: "Assignments",
    subcategory: "A1",
    subsubcategory: "",
    body: "Body 2",
    editorMode: "markdown",
    isPrivate: true,
    isAnonymous: true,
    isPinned: false,
    isMegathread: false,
    anonymousComments: false,
    updatedAt: 3000,
  });

  drafts.saveDraft({
    key: kEditThread,
    kind: "edit-thread",
    courseId: 101,
    threadId: 555,
    threadNumber: 12,
    threadType: "question",
    title: "Edited title",
    category: "General",
    subcategory: "",
    subsubcategory: "",
    body: "Edited body",
    editorMode: "markdown",
    isPrivate: false,
    isAnonymous: false,
    isPinned: false,
    isMegathread: false,
    anonymousComments: false,
    updatedAt: 2000,
  });

  drafts.saveDraft({
    key: kReply,
    kind: "new-comment",
    courseId: 101,
    threadId: 555,
    threadNumber: 12,
    threadTitle: "Thread 12",
    parentCommentId: 888,
    parentAuthorName: "Alice",
    commentType: "comment",
    body: "My reply",
    editorMode: "markdown",
    isAnonymous: false,
    isPrivate: false,
    updatedAt: 4000,
  });

  drafts.saveDraft({
    key: kEditComment,
    kind: "edit-comment",
    courseId: 101,
    threadId: 555,
    threadNumber: 12,
    threadTitle: "Thread 12",
    commentId: 888,
    commentType: "answer",
    body: "Updated answer",
    editorMode: "markdown",
    isAnonymous: false,
    isPrivate: false,
    updatedAt: 5000,
  });

  drafts.saveDraft({
    key: kOtherCourse,
    kind: "new-thread",
    draftId: "d3",
    courseId: 202,
    threadType: "post",
    title: "Other course",
    category: "",
    subcategory: "",
    subsubcategory: "",
    body: "Hello",
    editorMode: "markdown",
    isPrivate: false,
    isAnonymous: false,
    isPinned: false,
    isMegathread: false,
    anonymousComments: false,
    updatedAt: 6000,
  });

  assert.equal(notifications, 6);

  // Course 101 drafts sorted newest-first
  const c101 = drafts.listCourseDrafts(101);
  assert.deepEqual(structuredClone(c101.map((d) => d.key)), [
    kEditComment,
    kReply,
    k2,
    kEditThread,
    k1,
  ]);

  // Thread 555 drafts excludes new-thread drafts
  const t555 = drafts.listThreadDrafts(101, 555);
  assert.deepEqual(structuredClone(t555.map((d) => d.key)), [
    kEditComment,
    kReply,
    kEditThread,
  ]);

  // Delete single draft
  drafts.deleteDraft(kReply);
  assert.equal(drafts.getDraft(kReply), null);
  assert.equal(drafts.listThreadDrafts(101, 555).length, 2);

  // Clear course 101 leaves course 202 intact
  drafts.clearCourseDrafts(101);
  assert.equal(drafts.listCourseDrafts(101).length, 0);
  assert.equal(drafts.listCourseDrafts(202).length, 1);

  // Clear all
  drafts.clearAllDrafts();
  assert.equal(drafts.listAllDrafts().length, 0);

  unsub();
  drafts.setDraftsStoreForTesting(null);
});

test("gracefully discards corrupted draft JSON without throwing", () => {
  const drafts = loadDraftsModule();
  const store = createMemoryStore();
  drafts.setDraftsStoreForTesting(store);

  const badKey = drafts.makeEditThreadDraftKey(101, 99);
  store.set(badKey, "{not valid json");
  assert.equal(drafts.getDraft(badKey), null);
  assert.equal(store.getString(badKey), undefined);

  const invalidShapeKey = drafts.makeNewCommentDraftKey(101, 99, null);
  store.set(
    invalidShapeKey,
    JSON.stringify({ key: invalidShapeKey, kind: "unknown" }),
  );
  assert.equal(drafts.getDraft(invalidShapeKey), null);
  assert.equal(store.getString(invalidShapeKey), undefined);

  drafts.setDraftsStoreForTesting(null);
});
