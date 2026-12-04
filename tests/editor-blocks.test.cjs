const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const ts = require("typescript");

global.IS_REACT_ACT_ENVIRONMENT = true;

function loadTsModule(relPath, mocks = {}) {
  const filename = path.resolve(relPath);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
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
      if (id in mocks) return mocks[id];
      return require(id);
    },
  });
  return mod.exports;
}

function loadEditorBlocks() {
  const edDocument = loadTsModule("src/lib/edDocument.ts");
  return loadTsModule("src/lib/editorBlocks.ts", {
    "@/src/lib/edDocument": edDocument,
  });
}

function loadMarkdownTheme() {
  return loadTsModule("src/lib/markdownTheme.ts");
}

function loadRichContentEditor({ windowWidth = 390 } = {}) {
  const edDocument = loadTsModule("src/lib/edDocument.ts");
  const editorBlocks = loadEditorBlocks();
  const markdownTheme = loadMarkdownTheme();
  const readerMarkdown = loadTsModule("src/lib/readerMarkdown.ts");
  const makeIcon = (name) => (props) => React.createElement(name, props);
  const phosphor = {
    ArrowUUpLeftIcon: makeIcon("ArrowUUpLeftIcon"),
    ArrowClockwiseIcon: makeIcon("ArrowClockwiseIcon"),
    ArrowsOutSimpleIcon: makeIcon("ArrowsOutSimpleIcon"),
    ArrowUUpRightIcon: makeIcon("ArrowUUpRightIcon"),
    ArticleIcon: makeIcon("ArticleIcon"),
    BrowserIcon: makeIcon("BrowserIcon"),
    CaretDownIcon: makeIcon("CaretDownIcon"),
    CaretUpIcon: makeIcon("CaretUpIcon"),
    ChatCircleIcon: makeIcon("ChatCircleIcon"),
    CheckCircleIcon: makeIcon("CheckCircleIcon"),
    CheckIcon: makeIcon("CheckIcon"),
    CodeBlockIcon: makeIcon("CodeBlockIcon"),
    CodeIcon: makeIcon("CodeIcon"),
    DetectiveIcon: makeIcon("DetectiveIcon"),
    EyeSlashIcon: makeIcon("EyeSlashIcon"),
    FunctionIcon: makeIcon("FunctionIcon"),
    GlobeSimpleIcon: makeIcon("GlobeSimpleIcon"),
    InfoIcon: makeIcon("InfoIcon"),
    LightbulbIcon: makeIcon("LightbulbIcon"),
    LinkIcon: makeIcon("LinkIcon"),
    ListBulletsIcon: makeIcon("ListBulletsIcon"),
    ListNumbersIcon: makeIcon("ListNumbersIcon"),
    LockIcon: makeIcon("LockIcon"),
    MegaphoneIcon: makeIcon("MegaphoneIcon"),
    PencilSimpleIcon: makeIcon("PencilSimpleIcon"),
    PlayIcon: makeIcon("PlayIcon"),
    QuestionIcon: makeIcon("QuestionIcon"),
    QuotesIcon: makeIcon("QuotesIcon"),
    TextBIcon: makeIcon("TextBIcon"),
    TextHOneIcon: makeIcon("TextHOneIcon"),
    TextHTwoIcon: makeIcon("TextHTwoIcon"),
    TextItalicIcon: makeIcon("TextItalicIcon"),
    TextUnderlineIcon: makeIcon("TextUnderlineIcon"),
    TrashIcon: makeIcon("TrashIcon"),
    VideoCameraIcon: makeIcon("VideoCameraIcon"),
    WarningIcon: makeIcon("WarningIcon"),
    WarningOctagonIcon: makeIcon("WarningOctagonIcon"),
    XIcon: makeIcon("XIcon"),
  };
  const reactNative = {
    Keyboard: { dismiss: () => {} },
    KeyboardAvoidingView: "KeyboardAvoidingView",
    Modal: "Modal",
    Platform: { OS: "ios" },
    Pressable: "Pressable",
    ScrollView: "ScrollView",
    StyleSheet: {
      absoluteFill: {
        position: "absolute",
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
      },
    },
    Text: "Text",
    TextInput: "TextInput",
    useWindowDimensions: () => ({
      width: windowWidth,
      height: 844,
      scale: 3,
      fontScale: 1,
    }),
    View: "View",
  };
  const uniwind = {
    useUniwind: () => ({ theme: "light" }),
  };
  const dialog = loadTsModule("src/components/Dialog.tsx", {
    cn: { cn: (...args) => args.filter(Boolean).join(" ") },
    "phosphor-react-native": phosphor,
    "react-native": reactNative,
    uniwind,
  });
  const inlineDropdown = loadTsModule("src/components/InlineDropdown.tsx", {
    "phosphor-react-native": phosphor,
    "react-native": reactNative,
    uniwind,
  });
  const highlightedCodeInput = loadTsModule(
    "src/components/HighlightedCodeInput.tsx",
    {
      "react-native": reactNative,
      uniwind,
      "@/src/lib/codeRunner": { decodeFontStyle: () => ({}) },
      "@/src/lib/markdownTheme": markdownTheme,
      "@/src/providers/highlightProvider": {
        useOptionalHighlighter: () => null,
      },
    },
  );
  const webSnippetSandbox = loadTsModule("src/lib/webSnippetSandbox.ts", {});
  const webSnippetEditorBlock = loadTsModule(
    "src/components/WebSnippetEditorBlock.tsx",
    {
      cn: { cn: (...args) => args.filter(Boolean).join(" ") },
      "phosphor-react-native": phosphor,
      "react-native": reactNative,
      "react-native-webview": { WebView: "WebView" },
      uniwind,
      "@/src/components/HighlightedCodeInput": highlightedCodeInput,
      "@/src/lib/webSnippetSandbox": webSnippetSandbox,
    },
  );
  const codeRunOutput = loadTsModule("src/components/CodeRunOutput.tsx", {
    cn: { cn: (...args) => args.filter(Boolean).join(" ") },
    "phosphor-react-native": phosphor,
    "react-native": reactNative,
  });
  const useCodeRunnerMod = loadTsModule("src/hooks/useCodeRunner.ts", {
    "expo-router": { useGlobalSearchParams: () => ({}) },
    "@/src/lib/codeRunner": {
      runCode: () => {
        throw new Error("not mocked");
      },
    },
    "@/src/lib/utils": { interruptFiber: () => {} },
  });
  const codeEditorBlock = loadTsModule("src/components/CodeEditorBlock.tsx", {
    cn: { cn: (...args) => args.filter(Boolean).join(" ") },
    "phosphor-react-native": phosphor,
    "react-native": reactNative,
    uniwind,
    "@/src/components/CodeRunOutput": codeRunOutput,
    "@/src/components/HighlightedCodeInput": highlightedCodeInput,
    "@/src/hooks/useCodeRunner": useCodeRunnerMod,
    "@/src/lib/codeRunner": {
      isLangRunnable: (lang) => ["py", "js", "ts", "c", "cc"].includes(lang),
    },
    "@/src/lib/editorBlocks": editorBlocks,
    "@/src/lib/utils": { interruptFiber: () => {} },
  });

  return loadTsModule("src/components/RichContentEditor.tsx", {
    "@/src/components/CodeEditorBlock": codeEditorBlock,
    "@/src/components/Dialog": dialog,
    "@/src/components/ContentImage": {
      __esModule: true,
      default: "ContentImage",
    },
    "@/src/components/FileComponent": {
      __esModule: true,
      default: "FileComponent",
    },
    "@/src/components/InlineDropdown": inlineDropdown,
    "@/src/components/MarkdownContent": {
      __esModule: true,
      default: "MarkdownContent",
    },
    "@/src/components/VideoComponent": {
      __esModule: true,
      default: "VideoComponent",
    },
    "@/src/components/WebSnippetComponent": {
      __esModule: true,
      default: "WebSnippetComponent",
    },
    "@/src/components/WebSnippetEditorBlock": webSnippetEditorBlock,
    "@/src/lib/codeRunner": {
      isLangRunnable: (lang) => ["py", "js", "ts", "c", "cc"].includes(lang),
    },
    "@/src/lib/edDocument": edDocument,
    "@/src/lib/editorBlocks": editorBlocks,
    "@/src/lib/markdownTheme": markdownTheme,
    "@/src/lib/readerMarkdown": readerMarkdown,
    "phosphor-react-native": phosphor,
    "react-native-enriched-markdown": {
      EnrichedMarkdownText: "EnrichedMarkdownText",
      EnrichedMarkdownTextInput: "EnrichedMarkdownTextInput",
    },
    "react-native": reactNative,
    uniwind,
  });
}

test("parseMarkdownToEditorBlocks and serializeEditorBlocksToMarkdown round-trip mixed rich text, quotes, callouts, code, math, and media", () => {
  const { parseMarkdownToEditorBlocks, serializeEditorBlocksToMarkdown } =
    loadEditorBlocks();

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
  assert.deepEqual(structuredClone(blocks.map((b) => b.kind)), [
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
  assert.equal(blocks[2].calloutType, "warning");
  assert.equal(blocks[3].language, "py");
  assert.equal(blocks[4].latex, "x^2 + y^2 = r^2");
  assert.equal(blocks[5].src, "https://static.edusercontent.com/a.png");
  assert.equal(blocks[6].src, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");

  const roundTripped = serializeEditorBlocksToMarkdown(blocks);
  assert.equal(roundTripped, md);
});

test("fromInputMarkdown preserves inline code and unescapes legacy escaped backticks", () => {
  const { fromInputMarkdown } = loadEditorBlocks();

  const original = "Run `npm test` and check `foo_bar()` for **results**.";
  assert.equal(fromInputMarkdown(original), original);
  assert.equal(
    fromInputMarkdown(
      "Run \\`npm test\\` and check \\`foo_bar()\\` for **results**.",
    ),
    original,
  );
});

test("markdownTheme shares identical heading sizes, fonts, and link colors between reader and editor with stable object references", () => {
  const {
    getReaderMarkdownStyle,
    getEditorMarkdownStyle,
    getEditorTextStyle,
    ED_FONTS,
  } = loadMarkdownTheme();

  for (const isDark of [false, true]) {
    const readerA = getReaderMarkdownStyle(isDark);
    const readerB = getReaderMarkdownStyle(isDark);
    assert.equal(readerA, readerB, "reader style reference must stay stable");

    const editorA = getEditorMarkdownStyle(isDark);
    const editorB = getEditorMarkdownStyle(isDark);
    assert.equal(editorA, editorB, "editor style reference must stay stable");

    const editorText = getEditorTextStyle(isDark);
    assert.equal(readerA.paragraph.fontFamily, ED_FONTS.display);
    assert.equal(editorText.fontFamily, ED_FONTS.display);
    assert.equal(readerA.paragraph.color, editorText.color);
    assert.equal(readerA.link.color, editorA.link.color);
    assert.equal(readerA.h1.fontSize, editorA.h1.fontSize);
    assert.equal(readerA.h2.fontSize, editorA.h2.fontSize);
    assert.equal(readerA.h3.fontSize, editorA.h3.fontSize);
    assert.equal(readerA.h4.fontSize, editorA.h4.fontSize);
  }
});

test("RichContentToolbar renders single-view WYSIWYG controls with active states and no Write/Preview/XML tabs", () => {
  const { RichContentToolbar, EMPTY_ACTIVE_FORMATS } = loadRichContentEditor();

  const pressed = [];
  let renderer;
  act(() => {
    renderer = create(
      React.createElement(RichContentToolbar, {
        activeFormats: {
          ...EMPTY_ACTIVE_FORMATS,
          bold: true,
          callout: true,
        },
        canUndo: true,
        canRedo: false,
        onUndo: () => pressed.push("undo"),
        onRedo: () => pressed.push("redo"),
        onToolbarAction: (id) => pressed.push(id),
      }),
    );
  });

  const root = renderer.root;
  const tabs = root.findAll(
    (node) => node.props && node.props.accessibilityRole === "tab",
  );
  assert.equal(tabs.length, 0);

  const boldBtn = root.find(
    (node) => node.props && node.props.accessibilityLabel === "Bold",
  );
  assert.equal(boldBtn.props.accessibilityState.selected, true);

  const calloutBtn = root.find(
    (node) => node.props && node.props.accessibilityLabel === "Callout",
  );
  assert.equal(calloutBtn.props.accessibilityState.selected, true);

  const undoBtn = root.find(
    (node) => node.props && node.props.accessibilityLabel === "Undo",
  );
  assert.equal(undoBtn.props.disabled, false);

  const redoBtn = root.find(
    (node) => node.props && node.props.accessibilityLabel === "Redo",
  );
  assert.equal(redoBtn.props.disabled, true);

  act(() => {
    boldBtn.props.onPress();
    undoBtn.props.onPress();
  });
  assert.deepEqual(pressed, ["bold", "undo"]);

  const webSnippetBtn = root.find(
    (node) => node.props && node.props.accessibilityLabel === "Web snippet",
  );
  assert.ok(webSnippetBtn);
});

test("parseMarkdownToEditorBlocks and serializeEditorBlocksToMarkdown handle codeblock runnable/lines flags and multi-line web snippets", () => {
  const { parseMarkdownToEditorBlocks, serializeEditorBlocksToMarkdown } =
    loadEditorBlocks();

  const md = [
    "```py~rl\nprint('hi')\n```",
    '<web-snippet layout="compact" default-tab="preview"><web-snippet-file language="html">&lt;h1&gt;Hi&lt;/h1&gt;\n&lt;p&gt;World&lt;/p&gt;</web-snippet-file><web-snippet-file language="css">body {\n  color: red;\n}</web-snippet-file><web-snippet-file language="js">console.log(1);</web-snippet-file></web-snippet>',
  ].join("\n\n");

  const blocks = parseMarkdownToEditorBlocks(md);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].kind, "codeblock");
  assert.equal(blocks[0].language, "py");
  assert.equal(blocks[0].runnable, true);
  assert.equal(blocks[0].lineNumbers, true);

  assert.equal(blocks[1].kind, "websnippet");
  assert.equal(blocks[1].html, "<h1>Hi</h1>\n<p>World</p>");
  assert.equal(blocks[1].css, "body {\n  color: red;\n}");
  assert.equal(blocks[1].js, "console.log(1);");

  const serialized = serializeEditorBlocksToMarkdown(blocks);
  assert.equal(serialized, md);
});

test("isLikelyBrokenLatex flags broken LaTeX without rejecting valid expressions", () => {
  const { isLikelyBrokenLatex } = loadEditorBlocks();

  assert.equal(
    isLikelyBrokenLatex(
      "a+\\frac{b}{2}\\left\\{1\\right\\}\\Longrightarrow test",
    ),
    false,
  );
  assert.equal(isLikelyBrokenLatex("x^2 + y^2 = r^2"), false);
  assert.equal(isLikelyBrokenLatex("a \\\\ b"), false);
  assert.equal(isLikelyBrokenLatex("\\leftarrow"), false);
  assert.equal(
    isLikelyBrokenLatex("\\begin{matrix} a & b \\end{matrix}"),
    false,
  );

  assert.equal(isLikelyBrokenLatex("\\frac{1"), true);
  assert.equal(isLikelyBrokenLatex("x + }"), true);
  assert.equal(isLikelyBrokenLatex("a + \\"), true);
  assert.equal(isLikelyBrokenLatex("\\left( x + 1"), true);
  assert.equal(isLikelyBrokenLatex("\\begin{matrix} a & b"), true);
});

test("RichContentEditor callout dropdown opens a menu, code block toggles runnable/lines, web snippet has HTML/CSS/JS sections, and LaTeX/Link dialogs match spec", () => {
  const { default: RichContentEditor } = loadRichContentEditor();

  let latestValue = [
    "> [!NOTE]\n> Callout body",
    "```py\nprint('hi')\n```",
    '<web-snippet layout="compact" default-tab="preview"><web-snippet-file language="html">&lt;div&gt;hi&lt;/div&gt;</web-snippet-file><web-snippet-file language="css">div { color: blue; }</web-snippet-file><web-snippet-file language="js">alert(1)</web-snippet-file></web-snippet>',
    "$$\\frac{1$$",
  ].join("\n\n");

  let renderer;
  act(() => {
    renderer = create(
      React.createElement(RichContentEditor, {
        value: latestValue,
        courseId: 123,
        onChangeValue: (next) => {
          latestValue = next;
        },
      }),
    );
  });

  const root = renderer.root;

  // 1. Callout dropdown: tapping opens radio options instead of immediately cycling
  const calloutTrigger = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Callout type Info",
  );
  assert.equal(calloutTrigger.props.accessibilityState.expanded, false);
  act(() => {
    calloutTrigger.props.onPress();
  });
  assert.equal(calloutTrigger.props.accessibilityState.expanded, true);
  const radios = root.findAll(
    (n) => n.props && n.props.accessibilityRole === "radio",
  );
  assert.equal(radios.length, 4);
  // Select Error (4th option)
  act(() => {
    radios[3].props.onPress();
  });
  assert.match(latestValue, /> \[!CAUTION\]/);

  // 2. Code block: Runnable & Lines switches + Run button present
  const runnableSwitch = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Runnable",
  );
  const linesSwitch = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Lines",
  );
  const runBtn = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Run code",
  );
  assert.ok(runBtn);
  act(() => {
    runnableSwitch.props.onPress();
    linesSwitch.props.onPress();
  });
  assert.match(latestValue, /```py~rl\n/);

  // 3. Web snippet: HTML, CSS, JS, and Preview section tabs
  const htmlTab = root.find(
    (n) => n.props && n.props.accessibilityLabel === "HTML section",
  );
  const cssTab = root.find(
    (n) => n.props && n.props.accessibilityLabel === "CSS section",
  );
  const jsTab = root.find(
    (n) => n.props && n.props.accessibilityLabel === "JS section",
  );
  const previewTab = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Preview section",
  );
  assert.ok(htmlTab && cssTab && jsTab && previewTab);

  // 4. Broken LaTeX block does not render EnrichedMarkdownText with $$ fallback
  const enrichedTexts = root.findAllByType("EnrichedMarkdownText");
  assert.equal(enrichedTexts.length, 0);
  const textNodes = root.findAllByType("Text");
  const allText = textNodes
    .map((n) =>
      Array.isArray(n.props.children)
        ? n.props.children.join("")
        : String(n.props.children ?? ""),
    )
    .join(" ");
  assert.doesNotMatch(allText, /\$\$/);
  assert.doesNotMatch(allText, /Display Block/);
  assert.doesNotMatch(allText, /\bDelete\b/);
  assert.doesNotMatch(allText, /×/);

  // 5. Link dialog buttons are centered
  const cancelTexts = textNodes.filter((n) => n.props.children === "Cancel");
  assert.ok(cancelTexts.length >= 2);
  for (const t of cancelTexts) {
    assert.match(t.props.className, /text-center/);
  }
});

test("HighlightedCodeInput uses non-zero invisible rgba(1, 1, 1, 0) instead of transparent when Shiki tokens are active", () => {
  const markdownTheme = loadMarkdownTheme();
  const reactNative = {
    Platform: { OS: "android" },
    ScrollView: "ScrollView",
    Text: "Text",
    TextInput: "TextInput",
    View: "View",
  };
  const { default: HighlightedCodeInput } = loadTsModule(
    "src/components/HighlightedCodeInput.tsx",
    {
      "react-native": reactNative,
      uniwind: { useUniwind: () => ({ theme: "dark" }) },
      "@/src/lib/codeRunner": { decodeFontStyle: () => ({}) },
      "@/src/lib/markdownTheme": markdownTheme,
      "@/src/providers/highlightProvider": {
        useOptionalHighlighter: () => ({
          ready: true,
          error: null,
          tokenize: async () => [
            [{ content: "const x = 1;", color: "#79c0ff" }],
          ],
          tokenizeSync: () => [[{ content: "const x = 1;", color: "#79c0ff" }]],
        }),
      },
    },
  );

  let renderer;
  act(() => {
    renderer = create(
      React.createElement(HighlightedCodeInput, {
        initialCode: "const x = 1;",
        language: "js",
        onChangeCode: () => {},
      }),
    );
  });

  const input = renderer.root.findByType("TextInput");
  const flatStyle = Object.assign({}, ...input.props.style);
  assert.equal(flatStyle.color, "rgba(1, 1, 1, 0)");
  assert.notEqual(flatStyle.color, "transparent");
});

test("Video and Image render as dedicated editor components (not Attachment) and toolbar includes Insert video", () => {
  const { sanitizeVideoUrl } = loadEditorBlocks();
  assert.equal(
    sanitizeVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  );
  assert.equal(sanitizeVideoUrl("http://example.com/v.mp4"), null);
  assert.equal(sanitizeVideoUrl("javascript:alert(1)"), null);

  const { default: RichContentEditor, RichContentToolbar } =
    loadRichContentEditor();

  // Toolbar has Insert video action
  let toolbarRenderer;
  act(() => {
    toolbarRenderer = create(
      React.createElement(RichContentToolbar, {
        onToolbarAction: () => {},
      }),
    );
  });
  const videoToolbarBtn = toolbarRenderer.root.find(
    (n) => n.props && n.props.accessibilityLabel === "Insert video",
  );
  assert.ok(videoToolbarBtn);

  // Editor renders Video, Image, and File(Attachment) with their distinct headers
  let latestValue = [
    '<video src="https://www.youtube.com/watch?v=dQw4w9WgXcQ" width="431" height="242"/>',
    '<figure><image src="https://static.au.edusercontent.com/files/abc" width="269" height="202"/></figure>',
    '<file url="https://static.au.edusercontent.com/files/doc.pdf" filename="doc.pdf"/>',
  ].join("\n\n");

  let renderer;
  act(() => {
    renderer = create(
      React.createElement(RichContentEditor, {
        value: latestValue,
        onChangeValue: (next) => {
          latestValue = next;
        },
      }),
    );
  });

  const root = renderer.root;
  const headerTexts = root
    .findAllByType("Text")
    .map((n) => n.props.children)
    .filter((c) => c === "Video" || c === "Image" || c === "Attachment");
  assert.deepEqual(headerTexts, ["Video", "Image", "Attachment"]);

  // Video has an Edit video button that opens the Video modal and saves an updated URL
  const editVideoBtn = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Edit video",
  );
  act(() => {
    editVideoBtn.props.onPress();
  });
  const urlInput = root.find(
    (n) =>
      n.type === "TextInput" &&
      n.props.placeholder === "https://www.youtube.com/watch?v=...",
  );
  act(() => {
    urlInput.props.onChangeText("youtu.be/abc123XYZ");
  });
  const saveTexts = root
    .findAllByType("Text")
    .filter((n) => n.props.children === "Save");
  const saveBtn = saveTexts[saveTexts.length - 1].parent;
  act(() => {
    saveBtn.props.onPress();
  });
  assert.match(
    latestValue,
    /<video src="https:\/\/youtu\.be\/abc123XYZ" width="431" height="242"\/>/,
  );
});

test("RichContentEditor defaults to read-only rendered Preview and Edit mode unless experimentalWysiwyg is enabled", () => {
  const { default: RichContentEditor } = loadRichContentEditor();

  let latestValue = "Hello **world** and `code`";
  const editorRef = React.createRef();
  let renderer;
  act(() => {
    renderer = create(
      React.createElement(RichContentEditor, {
        ref: editorRef,
        value: latestValue,
        courseId: 42,
        onChangeValue: (next) => {
          latestValue = next;
        },
      }),
    );
  });

  const root = renderer.root;

  // Starts in Edit mode (raw Markdown TextInput + interactive block cards)
  const editBtn = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Edit mode",
  );
  const previewBtn = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Preview mode",
  );
  assert.equal(editBtn.props.accessibilityState.selected, true);
  assert.equal(previewBtn.props.accessibilityState.selected, false);
  assert.equal(root.findAllByType("EnrichedMarkdownTextInput").length, 0);
  assert.equal(root.findAllByType("MarkdownContent").length, 0);
  assert.ok(
    root.find(
      (n) =>
        n.type === "TextInput" &&
        n.props.value === "Hello **world** and `code`",
    ),
  );

  // Switch to Preview mode: renders full read-only MarkdownContent and disables formatting actions
  act(() => {
    previewBtn.props.onPress();
  });
  assert.equal(previewBtn.props.accessibilityState.selected, true);
  assert.equal(
    root.findAll(
      (n) =>
        n.type === "TextInput" &&
        n.props.value === "Hello **world** and `code`",
    ).length,
    0,
  );
  assert.equal(root.findAllByType("EnrichedMarkdownTextInput").length, 0);
  const renderedPreview = root.findByType("MarkdownContent");
  assert.equal(renderedPreview.props.node.tag, "document");
  assert.equal(renderedPreview.props.context.courseId, 42);

  const boldBtn = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Bold",
  );
  assert.equal(boldBtn.props.disabled, true);
  // Mode toggle itself remains enabled so user can return to Edit mode
  assert.equal(editBtn.props.disabled, false);

  // Switch back to Edit mode
  act(() => {
    editBtn.props.onPress();
  });
  assert.equal(editBtn.props.accessibilityState.selected, true);
  assert.equal(root.findAllByType("MarkdownContent").length, 0);
  assert.equal(boldBtn.props.disabled, false);
});

test("RichContentEditor experimentalWysiwyg mode switches between editable WYSIWYG Preview and Raw Markdown", () => {
  const { default: RichContentEditor } = loadRichContentEditor();

  let latestValue = "Hello **world**";
  const editorRef = React.createRef();
  let renderer;
  act(() => {
    renderer = create(
      React.createElement(RichContentEditor, {
        ref: editorRef,
        value: latestValue,
        experimentalWysiwyg: true,
        onChangeValue: (next) => {
          latestValue = next;
        },
      }),
    );
  });

  const root = renderer.root;

  // Starts in Preview (WYSIWYG) mode with EnrichedMarkdownTextInput
  const previewBtn = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Preview mode",
  );
  const rawBtn = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Raw mode",
  );
  assert.equal(previewBtn.props.accessibilityState.selected, true);
  assert.equal(rawBtn.props.accessibilityState.selected, false);
  assert.equal(root.findAllByType("EnrichedMarkdownTextInput").length, 1);

  // Switch to Raw mode: rich block becomes raw TextInput
  act(() => {
    rawBtn.props.onPress();
  });
  assert.equal(rawBtn.props.accessibilityState.selected, true);
  assert.equal(root.findAllByType("EnrichedMarkdownTextInput").length, 0);
  const rawInput = root.find(
    (n) => n.type === "TextInput" && n.props.value === "Hello **world**",
  );
  assert.ok(rawInput);

  // Toolbar bold action in Raw mode inserts raw **bold** syntax
  act(() => {
    editorRef.current.applyToolbarAction("bold");
  });
  assert.equal(latestValue, "Hello **world****bold**");

  // Switching back to Preview restores WYSIWYG EnrichedMarkdownTextInput
  act(() => {
    previewBtn.props.onPress();
  });
  assert.equal(previewBtn.props.accessibilityState.selected, true);
  assert.equal(root.findAllByType("EnrichedMarkdownTextInput").length, 1);
});

test("RichContentToolbar arranges Row 1 formatting actions and Row 2 embeds, separator, inserts, Edit / Preview toggle, and Undo / Redo", () => {
  const { RichContentToolbar, EMPTY_ACTIVE_FORMATS } = loadRichContentEditor();

  let renderer;
  act(() => {
    renderer = create(
      React.createElement(RichContentToolbar, {
        activeFormats: {
          ...EMPTY_ACTIVE_FORMATS,
          heading: true,
          headingLevel: 1,
        },
        viewMode: "raw",
        onChangeViewMode: () => {},
        onUndo: () => {},
        onRedo: () => {},
        onToolbarAction: () => {},
      }),
    );
  });

  const root = renderer.root;
  const toolbarContainer = root.findByType("View");
  const [row1, row2] = toolbarContainer.children;

  // Row 1 has all 11 text/paragraph formatting buttons (including Callout) in exact order and no Edit/Preview toggle
  const row1Labels = row1
    .findAll((n) => n.type === "Pressable" && n.props?.accessibilityLabel)
    .map((n) => n.props.accessibilityLabel);
  assert.deepEqual(row1Labels, [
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
  assert.equal(
    row1.findAll((n) => n.props?.accessibilityLabel === "Preview mode").length,
    0,
  );

  // Heading 1 / Heading 2 active states track headingLevel independently
  const h1Btn = row1.find((n) => n.props?.accessibilityLabel === "Heading 1");
  const h2Btn = row1.find((n) => n.props?.accessibilityLabel === "Heading 2");
  assert.equal(h1Btn.props.accessibilityState.selected, true);
  assert.equal(h2Btn.props.accessibilityState.selected, false);

  // Row 2 has Code block, Web snippet, visual separator, Insert link, LaTeX equation, Insert video, plus Edit / Preview + Undo / Redo
  const row2Scroll = row2.findByType("ScrollView");
  const row2ScrollChildren = row2Scroll.children;
  assert.equal(row2ScrollChildren.length, 6);
  assert.equal(row2ScrollChildren[2].type, "View");
  assert.equal(row2ScrollChildren[2].props.accessibilityElementsHidden, true);

  const row2Labels = row2
    .findAll((n) => n.type === "Pressable" && n.props?.accessibilityLabel)
    .map((n) => n.props.accessibilityLabel);
  assert.deepEqual(row2Labels, [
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

  // Narrow screens omit the Both split-view toggle
  assert.equal(
    root.findAll((n) => n.props?.accessibilityLabel === "Both mode").length,
    0,
  );
});

test("RichContentEditor heading1 inserts # Heading and heading2 inserts ## Heading in raw mode", () => {
  const { default: RichContentEditor } = loadRichContentEditor();

  let latestValue = "";
  const editorRef = React.createRef();
  act(() => {
    create(
      React.createElement(RichContentEditor, {
        ref: editorRef,
        value: "",
        onChangeValue: (next) => {
          latestValue = next;
        },
      }),
    );
  });

  act(() => {
    editorRef.current.applyToolbarAction("heading1");
  });
  assert.equal(latestValue, "# Heading");

  act(() => {
    editorRef.current.applyToolbarAction("heading2");
  });
  assert.equal(latestValue, "# Heading\n## Heading");
});

test("RichContentEditor shows Edit / Both / Preview toggle on foldable/large screens and renders edit + preview panes side by side", () => {
  const { default: RichContentEditor } = loadRichContentEditor({
    windowWidth: 840,
  });

  function Harness({ allowSplitView }) {
    const [val, setVal] = React.useState("Hello **foldable**");
    return React.createElement(RichContentEditor, {
      ref: editorRef,
      value: val,
      courseId: 77,
      allowSplitView,
      onChangeValue: setVal,
    });
  }

  const editorRef = React.createRef();
  let renderer;
  act(() => {
    renderer = create(React.createElement(Harness, { allowSplitView: true }));
  });

  const root = renderer.root;

  // Wide screens expose Edit, Both, and Preview toggles and start in Both mode
  const editBtn = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Edit mode",
  );
  const bothBtn = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Both mode",
  );
  const previewBtn = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Preview mode",
  );
  assert.equal(editBtn.props.accessibilityState.selected, false);
  assert.equal(bothBtn.props.accessibilityState.selected, true);
  assert.equal(previewBtn.props.accessibilityState.selected, false);

  // Side-by-side layout renders a flex-row body containing both raw TextInput and live MarkdownContent
  const splitRow = root.find(
    (n) =>
      n.type === "View" &&
      n.props.className === "flex-row" &&
      n.findAllByType("MarkdownContent").length === 1 &&
      n.findAll(
        (c) => c.type === "TextInput" && c.props.value === "Hello **foldable**",
      ).length === 1,
  );
  assert.ok(splitRow);
  const previewNode = splitRow.findByType("MarkdownContent");
  assert.equal(previewNode.props.node.tag, "document");
  assert.equal(previewNode.props.context.courseId, 77);

  // Formatting toolbar actions remain enabled and work in Both mode, updating live preview
  const boldBtn = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Bold",
  );
  assert.equal(boldBtn.props.disabled, false);
  act(() => {
    editorRef.current.applyToolbarAction("bold");
  });
  const updatedInput = root.find(
    (n) =>
      n.type === "TextInput" && n.props.value === "Hello **foldable****bold**",
  );
  assert.ok(updatedInput);
  assert.equal(root.findAllByType("MarkdownContent").length, 1);

  // Switching to Edit hides the preview pane; switching to Preview hides the editor and disables formatting
  act(() => {
    editBtn.props.onPress();
  });
  assert.equal(editBtn.props.accessibilityState.selected, true);
  assert.equal(root.findAllByType("MarkdownContent").length, 0);
  assert.equal(boldBtn.props.disabled, false);

  act(() => {
    previewBtn.props.onPress();
  });
  assert.equal(previewBtn.props.accessibilityState.selected, true);
  assert.equal(root.findAllByType("MarkdownContent").length, 1);
  assert.equal(boldBtn.props.disabled, true);

  // Switch back to Both, then simulate folding the device (allowSplitView -> false)
  act(() => {
    bothBtn.props.onPress();
  });
  assert.equal(bothBtn.props.accessibilityState.selected, true);
  assert.equal(root.findAllByType("MarkdownContent").length, 1);

  act(() => {
    renderer.update(React.createElement(Harness, { allowSplitView: false }));
  });
  // Folded: Both toggle disappears, Edit is selected, preview pane collapses, formatting stays enabled
  assert.equal(
    root.findAll((n) => n.props?.accessibilityLabel === "Both mode").length,
    0,
  );
  assert.equal(
    root.find((n) => n.props?.accessibilityLabel === "Edit mode").props
      .accessibilityState.selected,
    true,
  );
  assert.equal(root.findAllByType("MarkdownContent").length, 0);
  assert.equal(
    root.find((n) => n.props?.accessibilityLabel === "Bold").props.disabled,
    false,
  );

  // Unfolding restores side-by-side Both mode automatically
  act(() => {
    renderer.update(React.createElement(Harness, { allowSplitView: true }));
  });
  assert.equal(
    root.find((n) => n.props?.accessibilityLabel === "Both mode").props
      .accessibilityState.selected,
    true,
  );
  assert.equal(root.findAllByType("MarkdownContent").length, 1);
});

test("RichContentToolbar hides Both mode when experimentalWysiwyg is enabled even on wide screens", () => {
  const { RichContentToolbar } = loadRichContentEditor({ windowWidth: 900 });

  let renderer;
  act(() => {
    renderer = create(
      React.createElement(RichContentToolbar, {
        viewMode: "preview",
        onChangeViewMode: () => {},
        experimentalWysiwyg: true,
        allowSplitView: true,
        onToolbarAction: () => {},
      }),
    );
  });

  const root = renderer.root;
  assert.equal(
    root.findAll((n) => n.props?.accessibilityLabel === "Both mode").length,
    0,
  );
  assert.ok(root.find((n) => n.props?.accessibilityLabel === "Preview mode"));
  assert.ok(root.find((n) => n.props?.accessibilityLabel === "Raw mode"));
});

test("RichContentEditor inline formatting updates raw TextInput in-place without unmounting and defers new block focus until onLayout", () => {
  const { default: RichContentEditor } = loadRichContentEditor();

  const editorRef = React.createRef();
  let latestValue = "Hello";
  const focusedCalls = [];
  const selectionCalls = [];
  const mocksByPlaceholder = new Map();

  let renderer;
  act(() => {
    renderer = create(
      React.createElement(RichContentEditor, {
        ref: editorRef,
        value: latestValue,
        onChangeValue: (next) => {
          latestValue = next;
        },
      }),
      {
        createNodeMock: (element) => {
          if (element.type === "TextInput") {
            const key = element.props.placeholder ?? "__default__";
            let mock = mocksByPlaceholder.get(key);
            if (!mock) {
              mock = {
                key,
                _focused: true,
                isFocused: () => mock._focused,
                focus: () => {
                  mock._focused = true;
                  focusedCalls.push(mock);
                },
                setSelection: (start, end) => {
                  selectionCalls.push({ mock, start, end });
                },
              };
              mocksByPlaceholder.set(key, mock);
            }
            return mock;
          }
          return null;
        },
      },
    );
  });

  const root = renderer.root;
  const initialInput = root.find(
    (n) => n.type === "TextInput" && n.props.value === "Hello",
  );

  // Inline formatting actions must NOT unmount/remount the TextInput (which would dismiss the keyboard)
  act(() => {
    editorRef.current.applyToolbarAction("bold");
    editorRef.current.applyToolbarAction("italic");
    editorRef.current.applyToolbarAction("underline");
  });

  const afterFormatInput = root.find(
    (n) =>
      n.type === "TextInput" &&
      n.props.value === "Hello**bold***italic*_underlined_",
  );
  assert.strictEqual(
    afterFormatInput,
    initialInput,
    "inline formatting must reuse the same mounted TextInput fiber without remounting",
  );
  assert.ok(selectionCalls.length > 0);

  // Adding a quote block at the end must NOT synchronously focus before onLayout
  focusedCalls.length = 0;
  act(() => {
    editorRef.current.applyToolbarAction("quote");
  });
  assert.equal(
    focusedCalls.length,
    0,
    "newly inserted block must not focus before onLayout",
  );

  // Trigger onLayout on the new quote block wrapper -> now focuses the laid-out quote input
  const quoteWrapper = root.find(
    (n) =>
      n.type === "View" &&
      typeof n.props.onLayout === "function" &&
      n.findAll(
        (c) =>
          c.type === "TextInput" && c.props.placeholder === "Quoted text...",
      ).length === 1,
  );
  const quoteMock = mocksByPlaceholder.get("Quoted text...");
  assert.ok(quoteMock);
  quoteMock._focused = false;
  act(() => {
    quoteWrapper.props.onLayout();
  });
  assert.equal(focusedCalls.length, 1);
  assert.strictEqual(focusedCalls[0], quoteMock);
});

test("RichContentEditor ignores stale in-flight value echoes during rapid bulk delete without restoring chars or unmounting TextInput, while still honoring genuine Undo", () => {
  const { default: RichContentEditor } = loadRichContentEditor();

  const emitted = [];
  let renderer;
  act(() => {
    renderer = create(
      React.createElement(RichContentEditor, {
        value: "Hello **bold** world",
        onChangeValue: (next) => {
          emitted.push(next);
        },
      }),
    );
  });

  const root = renderer.root;
  const input = root.find(
    (n) => n.type === "TextInput" && n.props.value === "Hello **bold** world",
  );

  // Rapid bulk delete emits two changes before parent commits the first value
  act(() => {
    input.props.onChangeText("Hello **bold** worl");
    input.props.onChangeText("Hello **bold**");
  });
  assert.deepEqual(emitted, ["Hello **bold** worl", "Hello **bold**"]);

  // Parent echoes the first (now-stale) value: must NOT restore chars or remount TextInput
  act(() => {
    renderer.update(
      React.createElement(RichContentEditor, {
        value: "Hello **bold** worl",
        onChangeValue: (next) => {
          emitted.push(next);
        },
      }),
    );
  });
  const afterStaleEcho = root.find(
    (n) => n.type === "TextInput" && n.props.value === "Hello **bold**",
  );
  assert.strictEqual(
    afterStaleEcho,
    input,
    "stale in-flight echo must not unmount TextInput or restore deleted chars",
  );

  // Parent catches up to latest emitted value
  act(() => {
    renderer.update(
      React.createElement(RichContentEditor, {
        value: "Hello **bold**",
        onChangeValue: (next) => {
          emitted.push(next);
        },
      }),
    );
  });
  assert.equal(afterStaleEcho.props.value, "Hello **bold**");

  // Subsequent genuine external Undo MUST sync back to the editor
  act(() => {
    renderer.update(
      React.createElement(RichContentEditor, {
        value: "Hello **bold** world",
        onChangeValue: (next) => {
          emitted.push(next);
        },
      }),
    );
  });
  assert.ok(
    root.find(
      (n) => n.type === "TextInput" && n.props.value === "Hello **bold** world",
    ),
  );
});

test("RichContentEditor Undo restores earlier text even after batched edits returned to the starting value", () => {
  const { default: RichContentEditor } = loadRichContentEditor();

  const emitted = [];
  let renderer;
  act(() => {
    renderer = create(
      React.createElement(RichContentEditor, {
        value: "A",
        onChangeValue: (next) => {
          emitted.push(next);
        },
      }),
    );
  });

  const root = renderer.root;
  const input = root.find(
    (n) => n.type === "TextInput" && n.props.value === "A",
  );

  // Two edits emit "ABCD" and then "A" in the same batch; parent value stays "A"
  act(() => {
    input.props.onChangeText("ABCD");
    input.props.onChangeText("A");
  });
  assert.deepEqual(emitted, ["ABCD", "A"]);

  // Undo sets parent value to "ABCD": editor MUST replace blocks with "ABCD"
  act(() => {
    renderer.update(
      React.createElement(RichContentEditor, {
        value: "ABCD",
        onChangeValue: (next) => {
          emitted.push(next);
        },
      }),
    );
  });
  assert.ok(
    root.find((n) => n.type === "TextInput" && n.props.value === "ABCD"),
    "Undo must restore ABCD instead of treating it as a stale echo",
  );

  // Also cover batched X -> ABCD -> A -> ABCD where parent commits ABCD, then Undo sets A
  act(() => {
    const abcdInput = root.find(
      (n) => n.type === "TextInput" && n.props.value === "ABCD",
    );
    abcdInput.props.onChangeText("A");
    abcdInput.props.onChangeText("ABCD");
  });
  act(() => {
    renderer.update(
      React.createElement(RichContentEditor, {
        value: "A",
        onChangeValue: (next) => {
          emitted.push(next);
        },
      }),
    );
  });
  assert.ok(
    root.find((n) => n.type === "TextInput" && n.props.value === "A"),
    "Undo to A must not be swallowed after batched edits ending on ABCD",
  );

  // Also cover parent="A" -> batched emits "ABCD" then "AB" -> Undo sets "ABCD" with bumped externalSyncVersion
  act(() => {
    const aInput = root.find(
      (n) => n.type === "TextInput" && n.props.value === "A",
    );
    aInput.props.onChangeText("ABCD");
    aInput.props.onChangeText("AB");
  });
  act(() => {
    renderer.update(
      React.createElement(RichContentEditor, {
        value: "ABCD",
        externalSyncVersion: 1,
        onChangeValue: (next) => {
          emitted.push(next);
        },
      }),
    );
  });
  assert.ok(
    root.find((n) => n.type === "TextInput" && n.props.value === "ABCD"),
    "Undo to ABCD with bumped externalSyncVersion must replace AB instead of treating ABCD as a stale echo",
  );
});

test("RichContentEditor focuses the merged surviving rich block when unwrapping a quote before a code block", () => {
  const { default: RichContentEditor } = loadRichContentEditor();

  const editorRef = React.createRef();
  const initialMd = [
    "Rich A",
    "> Quote B",
    "```py\nprint('C')\n```",
    "Rich D",
  ].join("\n\n");
  let latestValue = initialMd;
  const focusedMocks = [];
  const mocksByValue = new Map();

  let renderer;
  act(() => {
    renderer = create(
      React.createElement(RichContentEditor, {
        ref: editorRef,
        value: latestValue,
        onChangeValue: (next) => {
          latestValue = next;
        },
      }),
      {
        createNodeMock: (element) => {
          if (element.type === "TextInput") {
            const label =
              element.props.placeholder === "Quoted text..."
                ? "quote"
                : element.props.placeholder === "Write code..."
                  ? "code"
                  : element.props.value === "Rich A" ||
                      element.props.value === "Rich A\n\nQuote B"
                    ? "richA"
                    : element.props.value === "Rich D"
                      ? "richD"
                      : `other:${element.props.value ?? ""}`;
            const mock = {
              label,
              _focused: false,
              isFocused: () => mock._focused,
              focus: () => {
                mock._focused = true;
                focusedMocks.push(mock);
              },
              setSelection: () => {},
            };
            mocksByValue.set(label, mock);
            return mock;
          }
          return null;
        },
      },
    );
  });

  const root = renderer.root;

  // Mark all blocks as laid out so deferred focus resolves cleanly
  const layoutNodes = root.findAll(
    (n) => typeof n.props?.onLayout === "function",
  );
  act(() => {
    for (const n of layoutNodes) {
      n.props.onLayout();
    }
  });

  // Focus quote B, then toggle quote off to unwrap it into rich A
  const quoteInput = root.find(
    (n) => n.type === "TextInput" && n.props.placeholder === "Quoted text...",
  );
  act(() => {
    quoteInput.props.onFocus();
  });

  focusedMocks.length = 0;
  act(() => {
    editorRef.current.applyToolbarAction("quote");
  });

  assert.equal(focusedMocks.length, 1);
  assert.equal(
    focusedMocks[0].label,
    "richA",
    "unwrapping quote B must focus the surviving rich A block, not code C",
  );
});
