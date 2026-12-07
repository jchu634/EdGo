import {
  createEditorHistory,
  pushEditorHistory,
  redoEditorHistory,
  undoEditorHistory,
} from "@/src/lib/editorHistory";

describe("editorHistory", () => {
  test("supports undo/redo across typing bursts and forced toolbar checkpoints", () => {
    let h = createEditorHistory("Hello");
    expect(h.past.length).toBe(0);
    expect(h.future.length).toBe(0);

    // Rapid single-char typing coalesces into one undo step
    h = pushEditorHistory(h, "Hello ", { now: 1000 });
    h = pushEditorHistory(h, "Hello w", { now: 1100 });
    h = pushEditorHistory(h, "Hello wo", { now: 1200 });
    h = pushEditorHistory(h, "Hello wor", { now: 1300 });
    expect(h.present).toBe("Hello wor");
    expect([...h.past]).toEqual(["Hello"]);

    // Toolbar action forces an immediate checkpoint
    h = pushEditorHistory(h, "Hello **wor**", {
      forceCheckpoint: true,
      now: 1350,
    });
    expect(h.present).toBe("Hello **wor**");
    expect([...h.past]).toEqual(["Hello", "Hello wor"]);

    // Undo reverts just the bold formatting first
    h = undoEditorHistory(h);
    expect(h.present).toBe("Hello wor");
    expect([...h.future]).toEqual(["Hello **wor**"]);

    // Second undo returns to initial value
    h = undoEditorHistory(h);
    expect(h.present).toBe("Hello");
    expect([...h.future]).toEqual(["Hello wor", "Hello **wor**"]);

    // Extra undo is a safe no-op
    const atStart = undoEditorHistory(h);
    expect(atStart.present).toBe("Hello");

    // Redo steps back forward
    h = redoEditorHistory(h);
    expect(h.present).toBe("Hello wor");
    h = redoEditorHistory(h);
    expect(h.present).toBe("Hello **wor**");
    expect(h.future.length).toBe(0);

    // New edit after undo clears redo stack
    h = undoEditorHistory(h);
    expect(h.future.length).toBe(1);
    h = pushEditorHistory(h, "Hello world", { now: 5000 });
    expect(h.future.length).toBe(0);
    expect(h.present).toBe("Hello world");
  });

  test("detects word/newline boundaries at the edited position rather than trailing character", () => {
    // Typing non-whitespace in the middle of text ending in a newline should coalesce
    let h = createEditorHistory("world\n");
    h = pushEditorHistory(h, "aworld\n", { now: 1000 });
    h = pushEditorHistory(h, "abworld\n", { now: 1100 });
    h = pushEditorHistory(h, "abcworld\n", { now: 1200 });
    expect([...h.past]).toEqual(["world\n"]);
    expect(h.present).toBe("abcworld\n");

    // Inserting a space in the middle should create a checkpoint even though text ends with "d" or "\n"
    h = pushEditorHistory(h, "abc world\n", { now: 1300 });
    expect([...h.past]).toEqual(["world\n", "abcworld\n"]);

    // Inserting a newline in the middle of text ending with non-whitespace creates a checkpoint
    let h2 = createEditorHistory("HelloWorld");
    h2 = pushEditorHistory(h2, "Hello1World", { now: 2000 });
    h2 = pushEditorHistory(h2, "Hello12World", { now: 2100 });
    expect([...h2.past]).toEqual(["HelloWorld"]);
    h2 = pushEditorHistory(h2, "Hello12\nWorld", { now: 2200 });
    expect([...h2.past]).toEqual(["HelloWorld", "Hello12World"]);
  });
});
