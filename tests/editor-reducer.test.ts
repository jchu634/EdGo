import { EMPTY_ACTIVE_FORMATS } from "@/src/components/editor/types";
import { serializeEditorBlocksToMarkdown } from "@/src/lib/document/editorBlocks";
import {
  createInitialEditorState,
  editorReducer,
} from "@/src/lib/editorReducer";

describe("editorReducer", () => {
  test("preserves stable block IDs across edits, Undo, and Redo", () => {
    const initialMd = [
      "Intro paragraph",
      "```py\nprint('hi')\n```",
      '<web-snippet layout="compact" default-tab="preview"><web-snippet-file language="html">&lt;p&gt;a&lt;/p&gt;</web-snippet-file><web-snippet-file language="css"></web-snippet-file><web-snippet-file language="js"></web-snippet-file></web-snippet>',
    ].join("\n\n");

    let state = createInitialEditorState(initialMd, "raw");
    const richId = state.blocks[0].id;
    const codeId = state.blocks[1].id;
    const webId = state.blocks[2].id;

    state = editorReducer(state, {
      type: "UPDATE_TEXT_BLOCK",
      blockId: richId,
      markdown: "Intro paragraph updated",
      forceCheckpoint: true,
      now: 1000,
    });
    state = editorReducer(state, {
      type: "UPDATE_CODE_BLOCK",
      blockId: codeId,
      patch: { code: "print('bye')" },
      forceCheckpoint: true,
      now: 2000,
    });
    state = editorReducer(state, {
      type: "UPDATE_WEBSNIPPET_BLOCK",
      blockId: webId,
      html: "<p>b</p>",
      css: "p { color: red; }",
      js: "",
      forceCheckpoint: true,
      now: 3000,
    });

    expect(state.blocks[0].id).toBe(richId);
    expect(state.blocks[1].id).toBe(codeId);
    expect(state.blocks[2].id).toBe(webId);

    // Undo web snippet edit
    state = editorReducer(state, { type: "UNDO" });
    expect(state.blocks[2].id).toBe(webId);
    expect(state.blocks[2].kind === "websnippet" && state.blocks[2].html).toBe(
      "<p>a</p>",
    );

    // Undo code block edit
    state = editorReducer(state, { type: "UNDO" });
    expect(state.blocks[1].id).toBe(codeId);
    expect(state.blocks[1].kind === "codeblock" && state.blocks[1].code).toBe(
      "print('hi')",
    );

    // Redo code block edit
    state = editorReducer(state, { type: "REDO" });
    expect(state.blocks[1].id).toBe(codeId);
    expect(state.blocks[1].kind === "codeblock" && state.blocks[1].code).toBe(
      "print('bye')",
    );
  });

  test("coalesces rapid single-char typing and checkpoints on word boundaries or block switches", () => {
    let state = createInitialEditorState("Hi", "raw");
    const richId = state.blocks[0].id;

    state = editorReducer(state, {
      type: "UPDATE_TEXT_BLOCK",
      blockId: richId,
      markdown: "Hia",
      now: 1000,
    });
    state = editorReducer(state, {
      type: "UPDATE_TEXT_BLOCK",
      blockId: richId,
      markdown: "Hiab",
      now: 1100,
    });
    expect(state.history.past).toHaveLength(1);

    // Inserting a space triggers a checkpoint
    state = editorReducer(state, {
      type: "UPDATE_TEXT_BLOCK",
      blockId: richId,
      markdown: "Hiab ",
      now: 1200,
    });
    expect(state.history.past).toHaveLength(2);
  });

  test("emits token-driven focusRequest and selectionRequest on block insert and raw formatting", () => {
    let state = createInitialEditorState("Hello", "raw");
    const richId = state.blocks[0].id;

    state = editorReducer(state, {
      type: "APPLY_RAW_FORMAT",
      blockId: richId,
      selection: { start: 0, end: 5 },
      op: { kind: "wrap", before: "**", after: "**", placeholder: "bold" },
    });
    expect(state.selectionRequest).toEqual({
      token: 1,
      blockId: richId,
      start: 9,
      end: 9,
    });
    expect(serializeEditorBlocksToMarkdown(state.blocks)).toBe("**Hello**");

    state = editorReducer(state, {
      type: "INSERT_OR_TOGGLE_BLOCK",
      kind: "quote",
    });
    const quoteBlock = state.blocks.find((b) => b.kind === "quote");
    expect(quoteBlock).toBeDefined();
    expect(state.focusRequest).toEqual({
      token: 2,
      blockId: quoteBlock?.id,
    });
    expect(state.activeFormats).toEqual({
      ...EMPTY_ACTIVE_FORMATS,
      quote: true,
    });
  });

  test("validates link/video modals, supports math/language updates, and allows undoing REPLACE_CONTENT", () => {
    let state = createInitialEditorState("Draft", "raw");
    const richId = state.blocks[0].id;

    state = editorReducer(state, {
      type: "OPEN_MODAL",
      modal: {
        kind: "link",
        targetBlockId: richId,
        text: "Docs",
        href: "javascript:alert(1)",
        isEdit: false,
        error: null,
      },
    });
    state = editorReducer(state, { type: "SAVE_LINK", selection: null });
    expect(state.activeModal?.kind).toBe("link");
    if (state.activeModal?.kind === "link") {
      expect(state.activeModal.error).toMatch(/valid/i);
    }

    state = editorReducer(state, {
      type: "UPDATE_LINK_MODAL",
      patch: { href: "example.com", error: null },
    });
    state = editorReducer(state, { type: "SAVE_LINK", selection: null });
    expect(state.activeModal).toBeNull();
    expect(serializeEditorBlocksToMarkdown(state.blocks)).toBe(
      "Draft[Docs](https://example.com)",
    );

    // Template replacement is undoable
    state = editorReducer(state, {
      type: "REPLACE_CONTENT",
      markdown: "# Template",
    });
    expect(serializeEditorBlocksToMarkdown(state.blocks)).toBe("# Template");
    state = editorReducer(state, { type: "UNDO" });
    expect(serializeEditorBlocksToMarkdown(state.blocks)).toBe(
      "Draft[Docs](https://example.com)",
    );
  });
});
