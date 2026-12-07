import {
  clearAllDrafts,
  clearCourseDrafts,
  deleteDraft,
  getDraft,
  listAllDrafts,
  listCourseDrafts,
  listThreadDrafts,
  makeEditCommentDraftKey,
  makeEditThreadDraftKey,
  makeNewCommentDraftKey,
  makeNewThreadDraftKey,
  saveDraft,
  setDraftsStoreForTesting,
  subscribeDrafts,
} from "@/src/lib/drafts";

function createMemoryStore() {
  const map = new Map<string, string>();
  return {
    getString: (k: string) => map.get(k),
    set: (k: string, v: string) => {
      map.set(k, v);
    },
    remove: (k: string) => {
      map.delete(k);
    },
    getAllKeys: () => Array.from(map.keys()),
  };
}

describe("drafts", () => {
  afterEach(() => {
    setDraftsStoreForTesting(null);
  });

  test("saves, lists, sorts, and deletes drafts across courses and threads", () => {
    const store = createMemoryStore();
    setDraftsStoreForTesting(store);

    let notifications = 0;
    const unsub = subscribeDrafts(() => {
      notifications += 1;
    });

    const k1 = makeNewThreadDraftKey(101, "d1");
    const k2 = makeNewThreadDraftKey(101, "d2");
    const kEditThread = makeEditThreadDraftKey(101, 555);
    const kReply = makeNewCommentDraftKey(101, 555, 888);
    const kEditComment = makeEditCommentDraftKey(101, 555, 888);
    const kOtherCourse = makeNewThreadDraftKey(202, "d3");

    saveDraft({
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

    saveDraft({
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

    saveDraft({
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

    saveDraft({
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

    saveDraft({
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

    saveDraft({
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

    expect(notifications).toBe(6);

    // Course 101 drafts sorted newest-first
    const c101 = listCourseDrafts(101);
    expect(c101.map((d) => d.key)).toEqual([
      kEditComment,
      kReply,
      k2,
      kEditThread,
      k1,
    ]);

    // Thread 555 drafts excludes new-thread drafts
    const t555 = listThreadDrafts(101, 555);
    expect(t555.map((d) => d.key)).toEqual([kEditComment, kReply, kEditThread]);

    // Delete single draft
    deleteDraft(kReply);
    expect(getDraft(kReply)).toBeNull();
    expect(listThreadDrafts(101, 555)).toHaveLength(2);

    // Clear course 101 leaves course 202 intact
    clearCourseDrafts(101);
    expect(listCourseDrafts(101)).toHaveLength(0);
    expect(listCourseDrafts(202)).toHaveLength(1);

    // Clear all
    clearAllDrafts();
    expect(listAllDrafts()).toHaveLength(0);

    unsub();
  });

  test("gracefully discards corrupted draft JSON without throwing", () => {
    const store = createMemoryStore();
    setDraftsStoreForTesting(store);

    const badKey = makeEditThreadDraftKey(101, 99);
    store.set(badKey, "{not valid json");
    expect(getDraft(badKey)).toBeNull();
    expect(store.getString(badKey)).toBeUndefined();

    const invalidShapeKey = makeNewCommentDraftKey(101, 99, null);
    store.set(
      invalidShapeKey,
      JSON.stringify({ key: invalidShapeKey, kind: "unknown" }),
    );
    expect(getDraft(invalidShapeKey)).toBeNull();
    expect(store.getString(invalidShapeKey)).toBeUndefined();
  });
});
