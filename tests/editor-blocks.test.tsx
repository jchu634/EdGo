import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Platform, useWindowDimensions } from "react-native";
import { useUniwind } from "uniwind";

// Shared tracker for TextInput imperative ref calls (focus / isFocused / setSelection)
interface TrackedInputHandle {
  placeholder: string | undefined;
  value: string | undefined;
  focused: boolean;
  focus: () => void;
  isFocused: () => boolean;
  setSelection: (start: number, end: number) => void;
}

const mockInputTracker = {
  defaultFocused: false,
  focusedCalls: [] as TrackedInputHandle[],
  selectionCalls: [] as Array<{
    handle: TrackedInputHandle;
    start: number;
    end: number;
  }>,
  handles: new Set<TrackedInputHandle>(),
  reset(defaultFocused = false) {
    this.defaultFocused = defaultFocused;
    this.focusedCalls = [];
    this.selectionCalls = [];
    this.handles.clear();
  },
};

jest.mock("react-native/Libraries/Components/TextInput/TextInput", () => {
  const ReactMod = require("react");
  const MockTextInput = ReactMod.forwardRef(
    (props: Record<string, unknown>, ref: React.Ref<TrackedInputHandle>) => {
      const handleRef = ReactMod.useRef(null as TrackedInputHandle | null);
      if (!handleRef.current) {
        const handle: TrackedInputHandle = {
          placeholder: props.placeholder as string | undefined,
          value: props.value as string | undefined,
          focused: mockInputTracker.defaultFocused,
          focus() {
            handle.focused = true;
            mockInputTracker.focusedCalls.push(handle);
          },
          isFocused() {
            return handle.focused;
          },
          setSelection(start: number, end: number) {
            mockInputTracker.selectionCalls.push({ handle, start, end });
          },
        };
        handleRef.current = handle;
      }
      handleRef.current.placeholder = props.placeholder as string | undefined;
      handleRef.current.value = props.value as string | undefined;

      ReactMod.useEffect(() => {
        const h = handleRef.current;
        if (h) mockInputTracker.handles.add(h);
        return () => {
          if (h) mockInputTracker.handles.delete(h);
        };
      }, []);

      ReactMod.useImperativeHandle(
        ref,
        () => handleRef.current as TrackedInputHandle,
        [],
      );
      return ReactMod.createElement("TextInput", props);
    },
  );
  MockTextInput.displayName = "TextInput";
  return { __esModule: true, default: MockTextInput };
});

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

jest.mock("react-native-webview", () => ({
  WebView: "WebView",
}));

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

const mockHighlighterState = {
  current: null as null | {
    ready: boolean;
    error: null;
    tokenize: () => Promise<Array<Array<{ content: string; color: string }>>>;
    tokenizeSync: () => Array<Array<{ content: string; color: string }>>;
  },
};

jest.mock("@/src/providers/highlightProvider", () => ({
  useOptionalHighlighter: () => mockHighlighterState.current,
}));

jest.mock("@/src/lib/codeRunner", () => ({
  decodeFontStyle: () => ({}),
  isLangRunnable: (lang: string) =>
    ["py", "js", "ts", "c", "cc"].includes(lang),
  runCode: () => {
    throw new Error("not mocked");
  },
}));

jest.mock("@/src/lib/effect/runtime", () => ({
  useAppRuntime: () => ({
    runFork: () => {
      throw new Error("not mocked");
    },
  }),
}));

import HighlightedCodeInput from "@/src/components/HighlightedCodeInput";
import RichContentEditor, {
  EMPTY_ACTIVE_FORMATS,
  type RichContentEditorHandle,
  RichContentToolbar,
} from "@/src/components/RichContentEditor";
import {
  isLikelyBrokenLatex,
  parseMarkdownToEditorBlocks,
  sanitizeVideoUrl,
  serializeEditorBlocksToMarkdown,
} from "@/src/lib/document/editorBlocks";
import {
  ED_FONTS,
  getEditorMarkdownStyle,
  getEditorTextStyle,
  getReaderMarkdownStyle,
} from "@/src/lib/markdownTheme";

async function flushFrames() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 25));
  });
}

describe("editorBlocks, markdownTheme, and RichContentEditor", () => {
  beforeEach(() => {
    mockInputTracker.reset(false);
    mockHighlighterState.current = null;
    (useUniwind as jest.Mock).mockReturnValue({ theme: "light" });
    jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({
      width: 390,
      height: 844,
      scale: 3,
      fontScale: 1,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("parseMarkdownToEditorBlocks and serializeEditorBlocksToMarkdown round-trip mixed rich text, quotes, callouts, code, math, and media", () => {
    const md = [
      "## Title\n\nHello **world** with _underline_ and ||spoiler||.",
      "> Quoted wisdom",
      "> [!WARNING]\n> Watch out!",
      "```py\nprint('hi')\n```",
      "$$x^2 + y^2 = r^2$$",
      '<figure><image src="https://static.edusercontent.com/a.png" width="400" height="300"/></figure>',
      '<video src="https://www.youtube.com/watch?v=dQw4w9WgXcQ" width="431" height="242"/>',
      '<file url="https://static.edusercontent.com/doc.pdf" filename="doc.pdf"/>',
      "Closing paragraph.",
    ].join("\n\n");

    const blocks = parseMarkdownToEditorBlocks(md);
    expect(blocks.map((b) => b.kind)).toEqual([
      "rich",
      "quote",
      "callout",
      "codeblock",
      "math",
      "image",
      "video",
      "passthrough",
      "rich",
    ]);
    expect(blocks[2].kind === "callout" && blocks[2].calloutType).toBe(
      "warning",
    );
    expect(blocks[3].kind === "codeblock" && blocks[3].language).toBe("py");
    expect(blocks[4].kind === "math" && blocks[4].latex).toBe(
      "x^2 + y^2 = r^2",
    );
    expect(blocks[5].kind === "image" && blocks[5].src).toBe(
      "https://static.edusercontent.com/a.png",
    );
    expect(blocks[6].kind === "video" && blocks[6].src).toBe(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    );

    expect(serializeEditorBlocksToMarkdown(blocks)).toBe(md);
  });

  test("markdownTheme shares identical heading sizes, fonts, and link colors between reader and editor with stable object references", () => {
    for (const isDark of [false, true]) {
      const readerA = getReaderMarkdownStyle(isDark);
      const readerB = getReaderMarkdownStyle(isDark);
      expect(readerA).toBe(readerB);

      const editorA = getEditorMarkdownStyle(isDark);
      const editorB = getEditorMarkdownStyle(isDark);
      expect(editorA).toBe(editorB);

      const editorText = getEditorTextStyle(isDark);
      expect(readerA.paragraph?.fontFamily).toBe(ED_FONTS.display);
      expect(editorText.fontFamily).toBe(ED_FONTS.display);
      expect(readerA.paragraph?.color).toBe(editorText.color);
      expect(readerA.link?.color).toBe(editorA.link?.color);
      expect(readerA.h1?.fontSize).toBe(editorA.h1?.fontSize);
      expect(readerA.h2?.fontSize).toBe(editorA.h2?.fontSize);
      expect(readerA.h3?.fontSize).toBe(editorA.h3?.fontSize);
      expect(readerA.h4?.fontSize).toBe(editorA.h4?.fontSize);
    }
  });

  test("RichContentToolbar renders single-view controls with active states and no Write/Preview/XML tabs", async () => {
    const pressed: string[] = [];
    const screen = await render(
      <RichContentToolbar
        activeFormats={{
          ...EMPTY_ACTIVE_FORMATS,
          bold: true,
          callout: true,
        }}
        canUndo
        canRedo={false}
        onUndo={() => pressed.push("undo")}
        onRedo={() => pressed.push("redo")}
        onToolbarAction={(id) => pressed.push(id)}
      />,
    );

    expect(screen.queryAllByRole("tab")).toHaveLength(0);

    const boldBtn = screen.getByLabelText("Bold");
    expect(boldBtn.props.accessibilityState.selected).toBe(true);

    const calloutBtn = screen.getByLabelText("Callout");
    expect(calloutBtn.props.accessibilityState.selected).toBe(true);

    const undoBtn = screen.getByLabelText("Undo");
    expect(undoBtn).toBeEnabled();

    const redoBtn = screen.getByLabelText("Redo");
    expect(redoBtn).toBeDisabled();

    await fireEvent.press(boldBtn);
    await fireEvent.press(undoBtn);
    expect(pressed).toEqual(["bold", "undo"]);

    expect(screen.getByLabelText("Web snippet")).toBeTruthy();
  });

  test("parseMarkdownToEditorBlocks and serializeEditorBlocksToMarkdown handle codeblock runnable/lines flags and multi-line web snippets", () => {
    const md = [
      "```py~rl\nprint('hi')\n```",
      '<web-snippet layout="compact" default-tab="preview"><web-snippet-file language="html">&lt;h1&gt;Hi&lt;/h1&gt;\n&lt;p&gt;World&lt;/p&gt;</web-snippet-file><web-snippet-file language="css">body {\n  color: red;\n}</web-snippet-file><web-snippet-file language="js">console.log(1);</web-snippet-file></web-snippet>',
    ].join("\n\n");

    const blocks = parseMarkdownToEditorBlocks(md);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].kind).toBe("codeblock");
    if (blocks[0].kind === "codeblock") {
      expect(blocks[0].language).toBe("py");
      expect(blocks[0].runnable).toBe(true);
      expect(blocks[0].lineNumbers).toBe(true);
    }

    expect(blocks[1].kind).toBe("websnippet");
    if (blocks[1].kind === "websnippet") {
      expect(blocks[1].html).toBe("<h1>Hi</h1>\n<p>World</p>");
      expect(blocks[1].css).toBe("body {\n  color: red;\n}");
      expect(blocks[1].js).toBe("console.log(1);");
    }

    expect(serializeEditorBlocksToMarkdown(blocks)).toBe(md);
  });

  test("isLikelyBrokenLatex flags broken LaTeX without rejecting valid expressions", () => {
    expect(
      isLikelyBrokenLatex(
        "a+\\frac{b}{2}\\left\\{1\\right\\}\\Longrightarrow test",
      ),
    ).toBe(false);
    expect(isLikelyBrokenLatex("x^2 + y^2 = r^2")).toBe(false);
    expect(isLikelyBrokenLatex("a \\\\ b")).toBe(false);
    expect(isLikelyBrokenLatex("\\leftarrow")).toBe(false);
    expect(isLikelyBrokenLatex("\\begin{matrix} a & b \\end{matrix}")).toBe(
      false,
    );

    expect(isLikelyBrokenLatex("\\frac{1")).toBe(true);
    expect(isLikelyBrokenLatex("x + }")).toBe(true);
    expect(isLikelyBrokenLatex("a + \\")).toBe(true);
    expect(isLikelyBrokenLatex("\\left( x + 1")).toBe(true);
    expect(isLikelyBrokenLatex("\\begin{matrix} a & b")).toBe(true);
  });

  test("RichContentEditor callout dropdown opens a menu, code block toggles runnable/lines, web snippet has HTML/CSS/JS sections, and LaTeX/Link dialogs match spec", async () => {
    let latestValue = [
      "> [!NOTE]\n> Callout body",
      "```py\nprint('hi')\n```",
      '<web-snippet layout="compact" default-tab="preview"><web-snippet-file language="html">&lt;div&gt;hi&lt;/div&gt;</web-snippet-file><web-snippet-file language="css">div { color: blue; }</web-snippet-file><web-snippet-file language="js">alert(1)</web-snippet-file></web-snippet>',
      "$$\\frac{1$$",
    ].join("\n\n");

    const screen = await render(
      <RichContentEditor
        value={latestValue}
        courseId={123}
        onChangeValue={(next) => {
          latestValue = next;
        }}
      />,
    );
    const root = screen.root;
    if (!root) throw new Error("Expected root");

    // 1. Callout dropdown: tapping opens radio options instead of immediately cycling
    const calloutTrigger = screen.getByLabelText("Callout type Info");
    expect(calloutTrigger.props.accessibilityState.expanded).toBe(false);
    await fireEvent.press(calloutTrigger);
    expect(calloutTrigger.props.accessibilityState.expanded).toBe(true);

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(4);
    await fireEvent.press(radios[3]);
    expect(latestValue).toMatch(/> \[!CAUTION\]/);

    // 2. Code block: Runnable & Lines switches + Run button present
    const runnableSwitch = screen.getByLabelText("Runnable");
    const linesSwitch = screen.getByLabelText("Lines");
    expect(screen.getByLabelText("Run code")).toBeTruthy();
    await fireEvent.press(runnableSwitch);
    await fireEvent.press(linesSwitch);
    expect(latestValue).toMatch(/```py~rl\n/);

    // 3. Web snippet: HTML, CSS, JS, and Preview section tabs
    expect(screen.getByLabelText("HTML section")).toBeTruthy();
    expect(screen.getByLabelText("CSS section")).toBeTruthy();
    expect(screen.getByLabelText("JS section")).toBeTruthy();
    expect(screen.getByLabelText("Preview section")).toBeTruthy();

    // 4. Broken LaTeX block does not render EnrichedMarkdownText with $$ fallback
    expect(
      root.queryAll((n) => n.type === "EnrichedMarkdownText"),
    ).toHaveLength(0);
    const allText = root
      .queryAll((n) => n.type === "Text")
      .map((n) =>
        Array.isArray(n.props.children)
          ? n.props.children.join("")
          : String(n.props.children ?? ""),
      )
      .join(" ");
    expect(allText).not.toMatch(/\$\$/);
    expect(allText).not.toMatch(/Display Block/);
    expect(allText).not.toMatch(/\bDelete\b/);
    expect(allText).not.toMatch(/×/);

    // 5. Opening Link and LaTeX dialogs renders centered Cancel buttons
    await fireEvent.press(screen.getByLabelText("Insert link"));
    const linkCancel = screen.getByText("Cancel");
    expect(String(linkCancel.props.className)).toMatch(/text-center/);
    await fireEvent.press(linkCancel);

    await fireEvent.press(screen.getByLabelText("LaTeX equation"));
    const latexCancel = screen.getByText("Cancel");
    expect(String(latexCancel.props.className)).toMatch(/text-center/);
    await fireEvent.press(latexCancel);
  });

  test("HighlightedCodeInput uses non-zero invisible rgba(1, 1, 1, 0) instead of transparent when Shiki tokens are active", async () => {
    const origOs = Platform.OS;
    Object.defineProperty(Platform, "OS", {
      value: "android",
      configurable: true,
    });
    (useUniwind as jest.Mock).mockReturnValue({ theme: "dark" });
    mockHighlighterState.current = {
      ready: true,
      error: null,
      tokenize: async () => [[{ content: "const x = 1;", color: "#79c0ff" }]],
      tokenizeSync: () => [[{ content: "const x = 1;", color: "#79c0ff" }]],
    };

    try {
      const screen = await render(
        <HighlightedCodeInput
          initialCode="const x = 1;"
          language="js"
          onChangeCode={() => {}}
        />,
      );
      const root = screen.root;
      if (!root) throw new Error("Expected root");
      const input = root.queryAll((n) => n.type === "TextInput")[0];
      const flatStyle = Object.assign({}, ...input.props.style);
      expect(flatStyle.color).toBe("rgba(1, 1, 1, 0)");
      expect(flatStyle.color).not.toBe("transparent");
    } finally {
      Object.defineProperty(Platform, "OS", {
        value: origOs,
        configurable: true,
      });
    }
  });

  test("Video and Image render as dedicated editor components (not Attachment) and toolbar includes Insert video", async () => {
    expect(
      sanitizeVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    ).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(sanitizeVideoUrl("http://example.com/v.mp4")).toBeNull();
    expect(sanitizeVideoUrl("javascript:alert(1)")).toBeNull();

    const toolbar = await render(
      <RichContentToolbar onToolbarAction={() => {}} />,
    );
    expect(toolbar.getByLabelText("Insert video")).toBeTruthy();
    await toolbar.unmount();

    let latestValue = [
      '<video src="https://www.youtube.com/watch?v=dQw4w9WgXcQ" width="431" height="242"/>',
      '<figure><image src="https://static.au.edusercontent.com/files/abc" width="269" height="202"/></figure>',
      '<file url="https://static.au.edusercontent.com/files/doc.pdf" filename="doc.pdf"/>',
    ].join("\n\n");

    const screen = await render(
      <RichContentEditor
        value={latestValue}
        onChangeValue={(next) => {
          latestValue = next;
        }}
      />,
    );
    const root = screen.root;
    if (!root) throw new Error("Expected root");

    const headerTexts = root
      .queryAll((n) => n.type === "Text")
      .map((n) => n.props.children)
      .filter((c) => c === "Video" || c === "Image" || c === "Attachment");
    expect(headerTexts).toEqual(["Video", "Image", "Attachment"]);

    await fireEvent.press(screen.getByLabelText("Edit video"));
    const urlInput = screen.getByPlaceholderText(
      "https://www.youtube.com/watch?v=...",
    );
    await fireEvent.changeText(urlInput, "youtu.be/abc123XYZ");
    const saveButtons = screen.getAllByText("Save");
    await fireEvent.press(saveButtons[saveButtons.length - 1]);
    expect(latestValue).toMatch(
      /<video src="https:\/\/youtu\.be\/abc123XYZ" width="431" height="242"\/>/,
    );
  });

  test("RichContentEditor switches between Edit mode and read-only rendered Preview", async () => {
    let latestValue = "Hello **world** and `code`";
    const editorRef = React.createRef<RichContentEditorHandle>();

    const screen = await render(
      <RichContentEditor
        ref={editorRef}
        value={latestValue}
        courseId={42}
        onChangeValue={(next) => {
          latestValue = next;
        }}
      />,
    );
    const root = screen.root;
    if (!root) throw new Error("Expected root");

    const editBtn = screen.getByLabelText("Edit mode");
    const previewBtn = screen.getByLabelText("Preview mode");
    expect(editBtn.props.accessibilityState.selected).toBe(true);
    expect(previewBtn.props.accessibilityState.selected).toBe(false);
    expect(root.queryAll((n) => n.type === "MarkdownContent")).toHaveLength(0);
    expect(
      root.queryAll(
        (n) => n.type === "TextInput" && n.props.value === latestValue,
      ),
    ).toHaveLength(1);

    await act(async () => {
      editorRef.current?.applyToolbarAction("bold");
    });
    expect(latestValue).toBe("Hello **world** and `code`**bold**");

    await fireEvent.press(previewBtn);
    expect(previewBtn.props.accessibilityState.selected).toBe(true);
    expect(
      root.queryAll(
        (n) =>
          n.type === "TextInput" &&
          n.props.value === "Hello **world** and `code`**bold**",
      ),
    ).toHaveLength(0);
    const renderedPreview = root.queryAll(
      (n) => n.type === "MarkdownContent",
    )[0];
    expect(renderedPreview.props.node.tag).toBe("document");
    expect(renderedPreview.props.context.courseId).toBe(42);

    const boldBtn = screen.getByLabelText("Bold");
    expect(boldBtn).toBeDisabled();
    expect(editBtn).toBeEnabled();

    await fireEvent.press(editBtn);
    expect(editBtn.props.accessibilityState.selected).toBe(true);
    expect(root.queryAll((n) => n.type === "MarkdownContent")).toHaveLength(0);
    expect(boldBtn).toBeEnabled();
  });

  test("RichContentToolbar arranges Row 1 formatting actions and Row 2 embeds, separator, inserts, Edit / Preview toggle, and Undo / Redo", async () => {
    const screen = await render(
      <RichContentToolbar
        activeFormats={{
          ...EMPTY_ACTIVE_FORMATS,
          heading: true,
          headingLevel: 1,
        }}
        viewMode="raw"
        onChangeViewMode={() => {}}
        onUndo={() => {}}
        onRedo={() => {}}
        onToolbarAction={() => {}}
      />,
    );
    const root = screen.root;
    if (!root) throw new Error("Expected root");

    const toolbarContainer = root.queryAll((n) => n.type === "View", {
      includeSelf: true,
    })[0];
    const [row1, row2] = toolbarContainer.children as Array<typeof root>;

    const row1Labels = row1
      .queryAll((n) => Boolean(n.props?.accessibilityLabel))
      .map((n) => n.props.accessibilityLabel);
    expect(row1Labels).toEqual([
      "Bold",
      "Italic",
      "Underline",
      "Spoiler",
      "Inline code",
      "Heading 1",
      "Heading 2",
      "Bullet list",
      "Numbered list",
      "Blockquote",
      "Callout",
    ]);
    expect(
      row1.queryAll((n) => n.props?.accessibilityLabel === "Preview mode"),
    ).toHaveLength(0);

    const h1Btn = screen.getByLabelText("Heading 1");
    const h2Btn = screen.getByLabelText("Heading 2");
    expect(h1Btn.props.accessibilityState.selected).toBe(true);
    expect(h2Btn.props.accessibilityState.selected).toBe(false);

    const row2Scroll = row2.queryAll(
      (n) => n.type === "RCTScrollView" || n.type === "ScrollView",
    )[0];
    const row2Inner = row2Scroll.queryAll(
      (n) => n.props.accessibilityElementsHidden === true,
    );
    expect(row2Inner).toHaveLength(1);

    const row2Labels = row2
      .queryAll((n) => Boolean(n.props?.accessibilityLabel))
      .map((n) => n.props.accessibilityLabel);
    expect(row2Labels).toEqual([
      "Code block",
      "Web snippet",
      "Insert link",
      "LaTeX equation",
      "Insert video",
      "Edit mode",
      "Preview mode",
      "Undo",
      "Redo",
    ]);

    expect(screen.queryByLabelText("Both mode")).toBeNull();
  });

  test("RichContentEditor heading1 inserts # Heading and heading2 inserts ## Heading in raw mode", async () => {
    let latestValue = "";
    const editorRef = React.createRef<RichContentEditorHandle>();
    await render(
      <RichContentEditor
        ref={editorRef}
        value=""
        onChangeValue={(next) => {
          latestValue = next;
        }}
      />,
    );

    await act(async () => {
      editorRef.current?.applyToolbarAction("heading1");
    });
    expect(latestValue).toBe("# Heading");

    await act(async () => {
      editorRef.current?.applyToolbarAction("heading2");
    });
    expect(latestValue).toBe("# Heading\n## Heading");
  });

  test("RichContentEditor shows Edit / Both / Preview toggle on foldable/large screens and renders edit + preview panes side by side", async () => {
    (useWindowDimensions as jest.Mock).mockReturnValue({
      width: 840,
      height: 844,
      scale: 3,
      fontScale: 1,
    });

    const editorRef = React.createRef<RichContentEditorHandle>();
    function Harness({ allowSplitView }: { allowSplitView: boolean }) {
      const [val, setVal] = React.useState("Hello **foldable**");
      return (
        <RichContentEditor
          ref={editorRef}
          value={val}
          courseId={77}
          allowSplitView={allowSplitView}
          onChangeValue={setVal}
        />
      );
    }

    const screen = await render(<Harness allowSplitView />);
    const root = screen.root;
    if (!root) throw new Error("Expected root");

    const editBtn = screen.getByLabelText("Edit mode");
    const bothBtn = screen.getByLabelText("Both mode");
    const previewBtn = screen.getByLabelText("Preview mode");
    expect(editBtn.props.accessibilityState.selected).toBe(false);
    expect(bothBtn.props.accessibilityState.selected).toBe(true);
    expect(previewBtn.props.accessibilityState.selected).toBe(false);

    const splitRow = root.queryAll(
      (n) =>
        n.type === "View" &&
        n.props.className === "flex-row" &&
        n.queryAll((c) => c.type === "MarkdownContent").length === 1 &&
        n.queryAll(
          (c) =>
            c.type === "TextInput" && c.props.value === "Hello **foldable**",
        ).length === 1,
    )[0];
    expect(splitRow).toBeDefined();
    const previewNode = splitRow.queryAll(
      (c) => c.type === "MarkdownContent",
    )[0];
    expect(previewNode.props.node.tag).toBe("document");
    expect(previewNode.props.context.courseId).toBe(77);

    const boldBtn = screen.getByLabelText("Bold");
    expect(boldBtn).toBeEnabled();
    await act(async () => {
      editorRef.current?.applyToolbarAction("bold");
    });
    expect(
      root.queryAll(
        (n) =>
          n.type === "TextInput" &&
          n.props.value === "Hello **foldable****bold**",
      ),
    ).toHaveLength(1);
    expect(root.queryAll((n) => n.type === "MarkdownContent")).toHaveLength(1);

    await fireEvent.press(editBtn);
    expect(editBtn.props.accessibilityState.selected).toBe(true);
    expect(root.queryAll((n) => n.type === "MarkdownContent")).toHaveLength(0);
    expect(boldBtn).toBeEnabled();

    await fireEvent.press(previewBtn);
    expect(previewBtn.props.accessibilityState.selected).toBe(true);
    expect(root.queryAll((n) => n.type === "MarkdownContent")).toHaveLength(1);
    expect(boldBtn).toBeDisabled();

    await fireEvent.press(bothBtn);
    expect(bothBtn.props.accessibilityState.selected).toBe(true);
    expect(root.queryAll((n) => n.type === "MarkdownContent")).toHaveLength(1);

    // Simulate folding the device
    await screen.rerender(<Harness allowSplitView={false} />);
    expect(screen.queryByLabelText("Both mode")).toBeNull();
    expect(
      screen.getByLabelText("Edit mode").props.accessibilityState.selected,
    ).toBe(true);
    expect(root.queryAll((n) => n.type === "MarkdownContent")).toHaveLength(0);
    expect(screen.getByLabelText("Bold")).toBeEnabled();

    // Unfolding restores side-by-side Both mode automatically
    await screen.rerender(<Harness allowSplitView />);
    expect(
      screen.getByLabelText("Both mode").props.accessibilityState.selected,
    ).toBe(true);
    expect(root.queryAll((n) => n.type === "MarkdownContent")).toHaveLength(1);
  });

  test("RichContentEditor inline formatting updates raw TextInput in-place without unmounting and defers new block focus until onLayout", async () => {
    mockInputTracker.reset(true);
    const editorRef = React.createRef<RichContentEditorHandle>();
    let latestValue = "Hello";

    const screen = await render(
      <RichContentEditor
        ref={editorRef}
        value={latestValue}
        onChangeValue={(next) => {
          latestValue = next;
        }}
      />,
    );
    const root = screen.root;
    if (!root) throw new Error("Expected root");

    const initialInput = root.queryAll(
      (n) => n.type === "TextInput" && n.props.value === "Hello",
    )[0];
    const initialHandle = Array.from(mockInputTracker.handles).find(
      (h) => h.value === "Hello",
    );
    expect(initialHandle).toBeDefined();

    // Inline formatting actions must NOT unmount/remount the TextInput
    await act(async () => {
      editorRef.current?.applyToolbarAction("bold");
      editorRef.current?.applyToolbarAction("italic");
      editorRef.current?.applyToolbarAction("underline");
    });
    await flushFrames();

    const afterFormatInput = root.queryAll(
      (n) =>
        n.type === "TextInput" &&
        n.props.value === "Hello**bold***italic*_underlined_",
    )[0];
    expect(afterFormatInput).toBe(initialInput);
    expect(mockInputTracker.selectionCalls.length).toBeGreaterThan(0);

    // Adding a quote block at the end must NOT synchronously focus before onLayout
    mockInputTracker.focusedCalls.length = 0;
    await act(async () => {
      editorRef.current?.applyToolbarAction("quote");
    });
    await flushFrames();
    expect(mockInputTracker.focusedCalls).toHaveLength(0);

    // Trigger onLayout on the new quote block wrapper -> now focuses the laid-out quote input
    const quoteWrapper = root.queryAll(
      (n) =>
        n.type === "View" &&
        typeof n.props.onLayout === "function" &&
        n.queryAll(
          (c) =>
            c.type === "TextInput" && c.props.placeholder === "Quoted text...",
        ).length === 1,
    )[0];
    const quoteHandle = Array.from(mockInputTracker.handles).find(
      (h) => h.placeholder === "Quoted text...",
    );
    expect(quoteHandle).toBeDefined();
    if (quoteHandle) quoteHandle.focused = false;
    await act(async () => {
      quoteWrapper.props.onLayout();
    });
    await flushFrames();
    expect(mockInputTracker.focusedCalls).toHaveLength(1);
    expect(mockInputTracker.focusedCalls[0]).toBe(quoteHandle);
  });

  test("RichContentEditor ignores stale in-flight value echoes during rapid bulk delete without restoring chars or unmounting TextInput, while still honoring genuine Undo", async () => {
    const emitted: string[] = [];
    const screen = await render(
      <RichContentEditor
        value="Hello **bold** world"
        onChangeValue={(next) => {
          emitted.push(next);
        }}
      />,
    );
    const root = screen.root;
    if (!root) throw new Error("Expected root");

    const input = root.queryAll(
      (n) => n.type === "TextInput" && n.props.value === "Hello **bold** world",
    )[0];

    await act(async () => {
      input.props.onChangeText("Hello **bold** worl");
      input.props.onChangeText("Hello **bold**");
    });
    expect(emitted).toEqual(["Hello **bold** worl", "Hello **bold**"]);

    // Parent echoes the first (now-stale) value: must NOT restore chars or remount TextInput
    await screen.rerender(
      <RichContentEditor
        value="Hello **bold** worl"
        onChangeValue={(next) => {
          emitted.push(next);
        }}
      />,
    );
    const afterStaleEcho = root.queryAll(
      (n) => n.type === "TextInput" && n.props.value === "Hello **bold**",
    )[0];
    expect(afterStaleEcho).toBe(input);

    // Parent catches up to latest emitted value
    await screen.rerender(
      <RichContentEditor
        value="Hello **bold**"
        onChangeValue={(next) => {
          emitted.push(next);
        }}
      />,
    );
    expect(afterStaleEcho.props.value).toBe("Hello **bold**");

    // Subsequent genuine external Undo MUST sync back to the editor
    await screen.rerender(
      <RichContentEditor
        value="Hello **bold** world"
        onChangeValue={(next) => {
          emitted.push(next);
        }}
      />,
    );
    expect(
      root.queryAll(
        (n) =>
          n.type === "TextInput" && n.props.value === "Hello **bold** world",
      ),
    ).toHaveLength(1);
  });

  test("RichContentEditor Undo restores earlier text even after batched edits returned to the starting value", async () => {
    const emitted: string[] = [];
    const screen = await render(
      <RichContentEditor
        value="A"
        onChangeValue={(next) => {
          emitted.push(next);
        }}
      />,
    );
    const root = screen.root;
    if (!root) throw new Error("Expected root");

    const input = root.queryAll(
      (n) => n.type === "TextInput" && n.props.value === "A",
    )[0];

    await act(async () => {
      input.props.onChangeText("ABCD");
      input.props.onChangeText("A");
    });
    expect(emitted).toEqual(["ABCD", "A"]);

    await screen.rerender(
      <RichContentEditor
        value="ABCD"
        onChangeValue={(next) => {
          emitted.push(next);
        }}
      />,
    );
    expect(
      root.queryAll((n) => n.type === "TextInput" && n.props.value === "ABCD"),
    ).toHaveLength(1);

    await act(async () => {
      const abcdInput = root.queryAll(
        (n) => n.type === "TextInput" && n.props.value === "ABCD",
      )[0];
      abcdInput.props.onChangeText("A");
      abcdInput.props.onChangeText("ABCD");
    });
    await screen.rerender(
      <RichContentEditor
        value="A"
        onChangeValue={(next) => {
          emitted.push(next);
        }}
      />,
    );
    expect(
      root.queryAll((n) => n.type === "TextInput" && n.props.value === "A"),
    ).toHaveLength(1);

    await act(async () => {
      const aInput = root.queryAll(
        (n) => n.type === "TextInput" && n.props.value === "A",
      )[0];
      aInput.props.onChangeText("ABCD");
      aInput.props.onChangeText("AB");
    });
    await screen.rerender(
      <RichContentEditor
        value="ABCD"
        externalSyncVersion={1}
        onChangeValue={(next) => {
          emitted.push(next);
        }}
      />,
    );
    expect(
      root.queryAll((n) => n.type === "TextInput" && n.props.value === "ABCD"),
    ).toHaveLength(1);
  });

  test("RichContentEditor focuses the merged surviving rich block when unwrapping a quote before a code block", async () => {
    const editorRef = React.createRef<RichContentEditorHandle>();
    const initialMd = [
      "Rich A",
      "> Quote B",
      "```py\nprint('C')\n```",
      "Rich D",
    ].join("\n\n");
    let latestValue = initialMd;

    const screen = await render(
      <RichContentEditor
        ref={editorRef}
        value={latestValue}
        onChangeValue={(next) => {
          latestValue = next;
        }}
      />,
    );
    const root = screen.root;
    if (!root) throw new Error("Expected root");

    const layoutNodes = root.queryAll(
      (n) => typeof n.props?.onLayout === "function",
    );
    await act(async () => {
      for (const n of layoutNodes) {
        n.props.onLayout();
      }
    });

    const quoteInput = root.queryAll(
      (n) => n.type === "TextInput" && n.props.placeholder === "Quoted text...",
    )[0];
    await act(async () => {
      quoteInput.props.onFocus();
    });

    mockInputTracker.focusedCalls.length = 0;
    await act(async () => {
      editorRef.current?.applyToolbarAction("quote");
    });
    await flushFrames();

    expect(mockInputTracker.focusedCalls).toHaveLength(1);
    expect(mockInputTracker.focusedCalls[0].value).toBe("Rich A\n\nQuote B");
  });
});
