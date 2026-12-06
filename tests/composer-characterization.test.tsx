import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { Effect, Layer } from "effect";
import {
  clearAllDrafts,
  getDraft,
  makeEditThreadDraftKey,
  makeNewCommentDraftKey,
  saveDraft,
  setDraftsStoreForTesting,
} from "@/src/lib/drafts";
import {
  EdApiClient,
  type EdApiClientShape,
} from "@/src/lib/effect/edApiClient";
import { NetworkError } from "@/src/lib/effect/errors";
import {
  AppRuntimeProvider,
  makeAppLayer,
  makeAppRuntime,
} from "@/src/lib/effect/runtime";
import { makeTestSessionLayer } from "@/src/lib/effect/session";
import type { ThreadDetail } from "@/src/lib/thread-detail";
import { createNodeDrizzleDb } from "@/tests/helpers/sqliteTestDb";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock("phosphor-react-native", () => {
  const ReactMod = require("react");
  return new Proxy(
    {},
    {
      get(_target, prop) {
        return (props: Record<string, unknown>) =>
          ReactMod.createElement(String(prop), props);
      },
    },
  );
});

jest.mock("react-native-webview", () => ({ WebView: "WebView" }));
jest.mock("react-native-enriched-markdown", () => ({
  EnrichedMarkdownText: "EnrichedMarkdownText",
}));
jest.mock("expo-router", () => ({
  useGlobalSearchParams: () => ({}),
}));
jest.mock("@/src/components/ContentImage", () => "ContentImage");
jest.mock("@/src/components/FileComponent", () => "FileComponent");
jest.mock("@/src/components/MarkdownContent", () => "MarkdownContent");
jest.mock("@/src/components/VideoComponent", () => "VideoComponent");
jest.mock("@/src/components/WebSnippetComponent", () => "WebSnippetComponent");
jest.mock("@/src/providers/highlightProvider", () => ({
  useOptionalHighlighter: () => null,
}));
jest.mock("@/src/providers/courseLayoutProvider", () => ({
  useCourseLayout: () => ({
    isWide: false,
    courseId: 101,
    isFullscreen: false,
  }),
}));
const mockShowDialog = jest.fn();
jest.mock("@/src/providers/modalProvider", () => ({
  useDialog: () => ({ showDialog: mockShowDialog }),
}));
jest.mock("@/src/providers/networkProvider", () => ({
  useNetwork: () => ({ isOnline: true }),
}));
jest.mock("@/src/lib/notifications", () => ({
  sendSubmissionFailedNotification: jest.fn(async () => true),
}));
jest.mock("@/src/lib/storage", () => ({
  getCachedCourse: () => null,
  getCachedCourseRole: () => "student",
  isStaffRole: () => false,
}));

import CommentComposerModal from "@/src/components/CommentComposerModal";
import ThreadComposerModal from "@/src/components/ThreadComposerModal";
import { sendSubmissionFailedNotification } from "@/src/lib/notifications";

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

function makeSampleThread(): ThreadDetail {
  return {
    id: 500,
    user_id: 1,
    number: 42,
    type: "question",
    title: "Question about Lab 4",
    content: '<document version="2.0"><paragraph>Help!</paragraph></document>',
    document: "Help!",
    category: "Labs",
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
    created_at: "2026-12-01T00:00:00Z",
    updated_at: null,
    is_starred: false,
    vote: 0,
    is_seen: true,
    comments: [],
    answers: [],
  };
}

function makeMockEdApiClientLayer(overrides: Partial<EdApiClientShape> = {}) {
  const unimplemented = (name: string) => () =>
    Effect.die(new Error(`Unimplemented mock EdApiClient.${name}`));
  return Layer.succeed(EdApiClient, {
    requestJson: unimplemented("requestJson"),
    requestNoContent: unimplemented("requestNoContent"),
    getUserAndCourses: unimplemented("getUserAndCourses"),
    getRegion: unimplemented("getRegion"),
    getThreads: unimplemented("getThreads"),
    searchThreads: unimplemented("searchThreads"),
    getThreadDetail: unimplemented("getThreadDetail"),
    markThreadViewed: unimplemented("markThreadViewed"),
    starThread: unimplemented("starThread"),
    unstarThread: unimplemented("unstarThread"),
    upvoteThread: unimplemented("upvoteThread"),
    unvoteThread: unimplemented("unvoteThread"),
    upvoteComment: unimplemented("upvoteComment"),
    unvoteComment: unimplemented("unvoteComment"),
    postThread: unimplemented("postThread"),
    editThread: unimplemented("editThread"),
    postComment: unimplemented("postComment"),
    editComment: unimplemented("editComment"),
    submitCodeRun: unimplemented("submitCodeRun"),
    ...overrides,
  } as EdApiClientShape);
}

describe("Transition 7 characterization: CommentComposerModal autosave, restore, undo/redo, and retry fallback", () => {
  beforeEach(() => {
    setDraftsStoreForTesting(createMemoryStore());
    mockShowDialog.mockClear();
    (sendSubmissionFailedNotification as jest.Mock).mockClear();
  });

  afterEach(() => {
    clearAllDrafts();
    setDraftsStoreForTesting(null);
    jest.useRealTimers();
  });

  test("debounces draft autosave by 350 ms, restores draft on reopen, and supports toolbar undo/redo", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "tok" });
    const runtime = makeAppRuntime(
      makeAppLayer({
        db,
        sessionLayer,
        edApiClientLayer: makeMockEdApiClientLayer(),
      }),
    );

    const thread = makeSampleThread();
    const draftKey = makeNewCommentDraftKey(101, thread.id, null);

    try {
      const screen = await render(
        <AppRuntimeProvider runtime={runtime}>
          <CommentComposerModal
            visible
            courseId={101}
            thread={thread}
            target={{ mode: "create", defaultType: "comment" }}
            onClose={jest.fn()}
            onSuccess={jest.fn()}
          />
        </AppRuntimeProvider>,
      );
      const root = screen.root;
      if (!root) throw new Error("Expected composer root");

      const input = root.queryAll((n) => n.type === "TextInput")[0];
      await act(async () => {
        input.props.onChangeText("First sentence ");
      });

      // Before 350 ms debounce elapses, draft is NOT yet written
      await act(async () => {
        jest.advanceTimersByTime(200);
      });
      expect(getDraft(draftKey)).toBeNull();

      // Typing again resets the 350 ms debounce timer
      await act(async () => {
        input.props.onChangeText("First sentence with edit");
      });
      await act(async () => {
        jest.advanceTimersByTime(250);
      });
      expect(getDraft(draftKey)).toBeNull();

      // Crossing 350 ms after the last edit persists the draft
      await act(async () => {
        jest.advanceTimersByTime(150);
      });
      const saved = getDraft(draftKey);
      expect(saved?.body).toBe("First sentence with edit");

      // Undo reverts to the earlier checkpoint, and Redo brings it back
      const undoBtn = screen.getByLabelText("Undo");
      const redoBtn = screen.getByLabelText("Redo");
      expect(undoBtn).toBeEnabled();
      await fireEvent.press(undoBtn);
      expect(
        root.queryAll(
          (n) => n.type === "TextInput" && n.props.value === "First sentence ",
        ),
      ).toHaveLength(1);
      expect(redoBtn).toBeEnabled();
      await fireEvent.press(redoBtn);
      expect(
        root.queryAll(
          (n) =>
            n.type === "TextInput" &&
            n.props.value === "First sentence with edit",
        ),
      ).toHaveLength(1);

      await screen.unmount();

      // Reopening the composer restores the persisted draft body
      const reopened = await render(
        <AppRuntimeProvider runtime={runtime}>
          <CommentComposerModal
            visible
            courseId={101}
            thread={thread}
            target={{ mode: "create", defaultType: "comment" }}
            onClose={jest.fn()}
            onSuccess={jest.fn()}
          />
        </AppRuntimeProvider>,
      );
      const reopenedRoot = reopened.root;
      if (!reopenedRoot) throw new Error("Expected reopened root");
      expect(
        reopenedRoot.queryAll(
          (n) =>
            n.type === "TextInput" &&
            n.props.value === "First sentence with edit",
        ),
      ).toHaveLength(1);
      await reopened.unmount();
    } finally {
      jest.useRealTimers();
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("returns unsent comment to drafts and notifies when submission exhausts network retries", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "tok" });
    let postAttempts = 0;
    const edApiClientLayer = makeMockEdApiClientLayer({
      postComment: () =>
        Effect.suspend(() => {
          postAttempts += 1;
          return Effect.fail(new NetworkError({ message: "Offline" }));
        }),
    });
    const runtime = makeAppRuntime(
      makeAppLayer({ db, sessionLayer, edApiClientLayer }),
    );

    const thread = makeSampleThread();
    const draftKey = makeNewCommentDraftKey(101, thread.id, null);
    saveDraft({
      key: draftKey,
      kind: "new-comment",
      courseId: 101,
      threadId: thread.id,
      threadNumber: thread.number,
      threadTitle: thread.title,
      parentCommentId: null,
      parentAuthorName: null,
      commentType: "comment",
      body: "Important reply body",
      editorMode: "markdown",
      isAnonymous: false,
      isPrivate: false,
      updatedAt: Date.now(),
    });

    const onClose = jest.fn();
    const onSuccess = jest.fn();

    try {
      const screen = await render(
        <AppRuntimeProvider runtime={runtime}>
          <CommentComposerModal
            visible
            courseId={101}
            thread={thread}
            target={{ mode: "create", defaultType: "comment" }}
            onClose={onClose}
            onSuccess={onSuccess}
          />
        </AppRuntimeProvider>,
      );

      // Press Post comment -> confirmation dialog opens -> press Confirm ("Comment")
      await fireEvent.press(screen.getByLabelText("Post comment"));

      const confirmBtn = screen.getByRole("button", { name: "Comment" });
      await fireEvent.press(confirmBtn);

      await waitFor(
        () => {
          expect(onClose).toHaveBeenCalledTimes(1);
        },
        { timeout: 10_000 },
      );

      expect(postAttempts).toBe(4); // 1 initial + 3 retries
      expect(onSuccess).not.toHaveBeenCalled();
      expect(getDraft(draftKey)?.body).toBe("Important reply body");
      expect(sendSubmissionFailedNotification).toHaveBeenCalledTimes(1);
      // OS notification succeeded, so no duplicate fallback alert dialog is shown
      expect(mockShowDialog).not.toHaveBeenCalled();

      await screen.unmount();
    } finally {
      jest.useRealTimers();
      await runtime.dispose();
      sqliteDb.close();
    }
  }, 15_000);

  test("never renders nested native RN Modals when opening confirm, link, math, or web snippet fullscreen overlays", async () => {
    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "tok" });
    const runtime = makeAppRuntime(
      makeAppLayer({
        db,
        sessionLayer,
        edApiClientLayer: makeMockEdApiClientLayer(),
      }),
    );

    const thread = makeSampleThread();
    const draftKey = makeNewCommentDraftKey(101, thread.id, null);
    saveDraft({
      key: draftKey,
      kind: "new-comment",
      courseId: 101,
      threadId: thread.id,
      threadNumber: thread.number,
      threadTitle: thread.title,
      parentCommentId: null,
      parentAuthorName: null,
      commentType: "comment",
      body: 'Hello\n\n<web-snippet layout="compact" default-tab="preview"><web-snippet-file language="html">&lt;p&gt;hi&lt;/p&gt;</web-snippet-file><web-snippet-file language="css"></web-snippet-file><web-snippet-file language="js"></web-snippet-file></web-snippet>',
      editorMode: "markdown",
      isAnonymous: false,
      isPrivate: false,
      updatedAt: Date.now(),
    });

    try {
      const screen = await render(
        <AppRuntimeProvider runtime={runtime}>
          <CommentComposerModal
            visible
            courseId={101}
            thread={thread}
            target={{ mode: "create", defaultType: "comment" }}
            onClose={jest.fn()}
            onSuccess={jest.fn()}
          />
        </AppRuntimeProvider>,
      );
      const root = screen.root;
      if (!root) throw new Error("Expected composer root");

      // Only the composer's own root Modal exists
      expect(
        root.queryAll((n) => n.type === "Modal", { includeSelf: true }),
      ).toHaveLength(1);

      // Opening Link dialog renders inside the in-modal overlay host (no nested Modal)
      await fireEvent.press(screen.getByLabelText("Insert link"));
      expect(screen.getByText("Insert Link")).toBeTruthy();
      expect(
        root.queryAll((n) => n.type === "Modal", { includeSelf: true }),
      ).toHaveLength(1);
      await fireEvent.press(screen.getByText("Cancel"));

      // Opening LaTeX dialog renders inside the in-modal overlay host
      await fireEvent.press(screen.getByLabelText("LaTeX equation"));
      expect(screen.getByText("Insert LaTeX Equation")).toBeTruthy();
      expect(
        root.queryAll((n) => n.type === "Modal", { includeSelf: true }),
      ).toHaveLength(1);
      await fireEvent.press(screen.getByText("Cancel"));

      // Expanding WebSnippet fullscreen preview uses the in-modal overlay host
      await fireEvent.press(screen.getByLabelText("Preview section"));
      await fireEvent.press(
        screen.getByLabelText("Expand web snippet preview"),
      );
      expect(screen.getByText("Web Snippet Preview")).toBeTruthy();
      expect(
        root.queryAll((n) => n.type === "Modal", { includeSelf: true }),
      ).toHaveLength(1);
      await fireEvent.press(
        screen.getByLabelText("Close fullscreen web snippet preview"),
      );

      // Opening submit confirmation dialog renders inside the in-modal overlay host
      await fireEvent.press(screen.getByLabelText("Post comment"));
      expect(screen.getByText("Post comment?")).toBeTruthy();
      expect(
        root.queryAll((n) => n.type === "Modal", { includeSelf: true }),
      ).toHaveLength(1);

      await screen.unmount();
    } finally {
      await runtime.dispose();
      sqliteDb.close();
    }
  });

  test("preserves unsaved edits across background thread refreshes, keeps WebSnippetEditor state on Undo/Redo, and deletes incompatible drafts", async () => {
    const store = createMemoryStore();
    setDraftsStoreForTesting(store);

    const { db, sqliteDb } = createNodeDrizzleDb();
    const { layer: sessionLayer } = makeTestSessionLayer({ apiKey: "tok" });
    const runtime = makeAppRuntime(
      makeAppLayer({
        db,
        sessionLayer,
        edApiClientLayer: makeMockEdApiClientLayer(),
      }),
    );

    const thread: ThreadDetail = {
      ...makeSampleThread(),
      content:
        '<document version="2.0"><paragraph>Original body</paragraph><web-snippet layout="compact" default-tab="preview"><web-snippet-file language="html">&lt;div&gt;demo&lt;/div&gt;</web-snippet-file><web-snippet-file language="css"></web-snippet-file><web-snippet-file language="js"></web-snippet-file></web-snippet></document>',
    };

    // Seed an incompatible pre-existing draft under the edit-thread key
    const editDraftKey = makeEditThreadDraftKey(101, thread.id);
    store.set(
      editDraftKey,
      JSON.stringify({ key: editDraftKey, kind: "legacy-draft", body: "old" }),
    );

    try {
      const screen = await render(
        <AppRuntimeProvider runtime={runtime}>
          <ThreadComposerModal
            visible
            mode="edit"
            courseId={101}
            existingThread={thread}
            onClose={jest.fn()}
            onSuccess={jest.fn()}
          />
        </AppRuntimeProvider>,
      );
      const root = screen.root;
      if (!root) throw new Error("Expected thread composer root");

      // Incompatible draft was ignored and deleted on load
      expect(store.getString(editDraftKey)).toBeUndefined();

      // Switch WebSnippetEditor to CSS tab
      await fireEvent.press(screen.getByLabelText("CSS section"));
      expect(
        screen.getByLabelText("CSS section").props.accessibilityState.selected,
      ).toBe(true);

      // Edit the body text block
      const bodyInput = root.queryAll(
        (n) => n.type === "TextInput" && n.props.value === "Original body",
      )[0];
      await act(async () => {
        bodyInput.props.onChangeText("Edited body ");
      });

      // Background refresh passes a fresh existingThread object with the same id
      const refreshedThread: ThreadDetail = {
        ...thread,
        view_count: thread.view_count + 5,
      };
      await screen.rerender(
        <AppRuntimeProvider runtime={runtime}>
          <ThreadComposerModal
            visible
            mode="edit"
            courseId={101}
            existingThread={refreshedThread}
            onClose={jest.fn()}
            onSuccess={jest.fn()}
          />
        </AppRuntimeProvider>,
      );

      // Unsaved body edit is preserved across background refresh
      expect(
        root.queryAll(
          (n) => n.type === "TextInput" && n.props.value === "Edited body ",
        ),
      ).toHaveLength(1);

      // Undo & Redo do NOT reset WebSnippetEditor's active CSS tab
      await fireEvent.press(screen.getByLabelText("Undo"));
      expect(
        root.queryAll(
          (n) => n.type === "TextInput" && n.props.value === "Original body",
        ),
      ).toHaveLength(1);
      expect(
        screen.getByLabelText("CSS section").props.accessibilityState.selected,
      ).toBe(true);

      await fireEvent.press(screen.getByLabelText("Redo"));
      expect(
        root.queryAll(
          (n) => n.type === "TextInput" && n.props.value === "Edited body ",
        ),
      ).toHaveLength(1);
      expect(
        screen.getByLabelText("CSS section").props.accessibilityState.selected,
      ).toBe(true);

      await screen.unmount();
    } finally {
      await runtime.dispose();
      sqliteDb.close();
    }
  });
});
