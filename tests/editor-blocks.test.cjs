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
  return loadTsModule("src/lib/editorBlocks.ts");
}

function loadMarkdownTheme() {
  return loadTsModule("src/lib/markdownTheme.ts");
}

function loadRichContentEditor() {
  const edDocument = loadTsModule("src/lib/edDocument.ts");
  const editorBlocks = loadEditorBlocks();
  const markdownTheme = loadMarkdownTheme();
  const readerMarkdown = loadTsModule("src/lib/readerMarkdown.ts");
  const makeIcon = (name) => (props) => React.createElement(name, props);

  return loadTsModule("src/components/RichContentEditor.tsx", {
    "@/src/components/ContentImage": {
      __esModule: true,
      default: "ContentImage",
    },
    "@/src/components/FileComponent": {
      __esModule: true,
      default: "FileComponent",
    },
    "@/src/components/VideoComponent": {
      __esModule: true,
      default: "VideoComponent",
    },
    "@/src/components/WebSnippetComponent": {
      __esModule: true,
      default: "WebSnippetComponent",
    },
    "@/src/lib/edDocument": edDocument,
    "@/src/lib/editorBlocks": editorBlocks,
    "@/src/lib/markdownTheme": markdownTheme,
    "@/src/lib/readerMarkdown": readerMarkdown,
    "phosphor-react-native": {
      ArrowUUpLeftIcon: makeIcon("ArrowUUpLeftIcon"),
      ArrowUUpRightIcon: makeIcon("ArrowUUpRightIcon"),
      CheckCircleIcon: makeIcon("CheckCircleIcon"),
      CheckIcon: makeIcon("CheckIcon"),
      CodeBlockIcon: makeIcon("CodeBlockIcon"),
      CodeIcon: makeIcon("CodeIcon"),
      EyeSlashIcon: makeIcon("EyeSlashIcon"),
      FunctionIcon: makeIcon("FunctionIcon"),
      InfoIcon: makeIcon("InfoIcon"),
      LinkIcon: makeIcon("LinkIcon"),
      ListBulletsIcon: makeIcon("ListBulletsIcon"),
      ListNumbersIcon: makeIcon("ListNumbersIcon"),
      QuotesIcon: makeIcon("QuotesIcon"),
      TextBIcon: makeIcon("TextBIcon"),
      TextHOneIcon: makeIcon("TextHOneIcon"),
      TextItalicIcon: makeIcon("TextItalicIcon"),
      TextUnderlineIcon: makeIcon("TextUnderlineIcon"),
      TrashIcon: makeIcon("TrashIcon"),
      WarningIcon: makeIcon("WarningIcon"),
      WarningOctagonIcon: makeIcon("WarningOctagonIcon"),
      XIcon: makeIcon("XIcon"),
    },
    "react-native-enriched-markdown": {
      EnrichedMarkdownText: "EnrichedMarkdownText",
      EnrichedMarkdownTextInput: "EnrichedMarkdownTextInput",
    },
    "react-native": {
      KeyboardAvoidingView: "KeyboardAvoidingView",
      Modal: "Modal",
      Platform: { OS: "ios" },
      Pressable: "Pressable",
      ScrollView: "ScrollView",
      Text: "Text",
      TextInput: "TextInput",
      View: "View",
    },
    uniwind: {
      useUniwind: () => ({ theme: "light" }),
    },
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
    "Closing paragraph.",
  ].join("\n\n");

  const blocks = parseMarkdownToEditorBlocks(md);
  assert.deepEqual(structuredClone(blocks.map((b) => b.kind)), [
    "rich",
    "quote",
    "callout",
    "codeblock",
    "math",
    "passthrough",
    "rich",
  ]);
  assert.equal(blocks[2].calloutType, "warning");
  assert.equal(blocks[3].language, "py");
  assert.equal(blocks[4].latex, "x^2 + y^2 = r^2");

  const roundTripped = serializeEditorBlocksToMarkdown(blocks);
  assert.equal(roundTripped, md);
});

test("toInputMarkdown and fromInputMarkdown preserve inline code backticks across EnrichedMarkdownTextInput", () => {
  const { toInputMarkdown, fromInputMarkdown } = loadEditorBlocks();

  const original = "Run `npm test` and check `foo_bar()` for **results**.";
  const escapedForInput = toInputMarkdown(original);
  assert.equal(
    escapedForInput,
    "Run \\`npm test\\` and check \\`foo_bar()\\` for **results**.",
  );

  const restored = fromInputMarkdown(escapedForInput);
  assert.equal(restored, original);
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
});
