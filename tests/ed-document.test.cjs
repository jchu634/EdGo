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

function loadEdDocument() {
  return loadTsModule("src/lib/edDocument.ts");
}

function loadRenderXml() {
  return loadTsModule("src/lib/renderXML.tsx", {
    "expo-router": { useRouter: () => ({ push: () => {} }) },
    "phosphor-react-native": {
      CheckCircleIcon: (props) => React.createElement("CheckCircleIcon", props),
      InfoIcon: (props) => React.createElement("InfoIcon", props),
      WarningIcon: (props) => React.createElement("WarningIcon", props),
      XCircleIcon: (props) => React.createElement("XCircleIcon", props),
    },
    "ratex-react-native": { RaTeXView: "RaTeXView" },
    "react-native": { Text: "Text", View: "View" },
    uniwind: { withUniwind: (Component) => Component },
    "@/src/components/CodeBlock": { __esModule: true, default: "CodeBlock" },
    "@/src/components/ContentImage": {
      __esModule: true,
      default: "ContentImage",
    },
    "@/src/components/FileComponent": {
      __esModule: true,
      default: "FileComponent",
    },
    "@/src/components/LinkText": { __esModule: true, default: "LinkText" },
    "@/src/components/SpoilerText": {
      __esModule: true,
      default: "SpoilerText",
    },
    "@/src/components/VideoComponent": {
      __esModule: true,
      default: "VideoComponent",
    },
    "@/src/components/WebSnippetComponent": {
      __esModule: true,
      default: "WebSnippetComponent",
    },
  });
}

function collectText(node) {
  if (node == null) return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join("");
  if (typeof node === "object" && "children" in node) {
    return collectText(node.children);
  }
  return "";
}

test("markdownToEdXml converts paragraphs, inline marks, links, math, and escapes XML", () => {
  const { markdownToEdXml } = loadEdDocument();

  const md = [
    "Hello **bold**, *italic*, __underlined__, `a < b & c`, and [Ed](https://edstem.org?a=1&b=2).",
    "",
    "Equation: $x^2 + y^2$ and price $5 to $10.",
  ].join("\n");

  const xml = markdownToEdXml(md);
  assert.equal(
    xml,
    '<document version="2.0">' +
      '<paragraph>Hello <bold>bold</bold>, <italic>italic</italic>, <underline>underlined</underline>, <code>a &lt; b &amp; c</code>, and <link href="https://edstem.org?a=1&amp;b=2">Ed</link>.</paragraph>' +
      "<paragraph>Equation: <math>x^2 + y^2</math> and price $5 to $10.</paragraph>" +
      "</document>",
  );
});

test("markdownToEdXml converts headings, lists, blockquotes, code blocks, callouts, and spoilers", () => {
  const { markdownToEdXml } = loadEdDocument();

  const md = [
    "# Main Title",
    "",
    "- First item",
    "- Second **item**",
    "",
    "1. Step one",
    "2. Step two",
    "",
    "> Quoted note",
    "",
    "```python",
    "print('hi <world>')",
    "```",
    "",
    "```",
    "plain pre",
    "```",
    "",
    ":::warning",
    "Watch out!",
    ":::",
    "",
    ">! Secret answer",
  ].join("\n");

  const xml = markdownToEdXml(md);
  assert.match(xml, /<heading level="1">Main Title<\/heading>/);
  assert.match(
    xml,
    /<list style="bullet"><list-item><paragraph>First item<\/paragraph><\/list-item><list-item><paragraph>Second <bold>item<\/bold><\/paragraph><\/list-item><\/list>/,
  );
  assert.match(
    xml,
    /<list style="number"><list-item><paragraph>Step one<\/paragraph><\/list-item><list-item><paragraph>Step two<\/paragraph><\/list-item><\/list>/,
  );
  assert.match(
    xml,
    /<blockquote><paragraph>Quoted note<\/paragraph><\/blockquote>/,
  );
  assert.match(
    xml,
    /<snippet language="python" runnable="false"><snippet-file>print\(&apos;hi &lt;world&gt;&apos;\)<\/snippet-file><\/snippet>/,
  );
  assert.match(xml, /<pre>plain pre<\/pre>/);
  assert.match(
    xml,
    /<callout type="warning"><paragraph>Watch out!<\/paragraph><\/callout>/,
  );
  assert.match(
    xml,
    /<spoiler><paragraph>Secret answer<\/paragraph><\/spoiler>/,
  );
});

test("edXmlToMarkdown preserves existing media elements across edit round-trip", () => {
  const { edXmlToMarkdown, markdownToEdXml } = loadEdDocument();

  const originalXml =
    '<document version="2.0">' +
    "<paragraph>See screenshot below:</paragraph>" +
    '<figure><image src="https://static.us.edusercontent.com/files/abc" width="800" height="600"/></figure>' +
    '<file url="https://static.us.edusercontent.com/files/doc.pdf" filename="doc.pdf"/>' +
    "<paragraph>Thanks!</paragraph>" +
    "</document>";

  const md = edXmlToMarkdown(originalXml);
  assert.match(md, /See screenshot below:/);
  assert.match(
    md,
    /<figure><image src="https:\/\/static\.us\.edusercontent\.com\/files\/abc" width="800" height="600"\/><\/figure>/,
  );
  assert.match(
    md,
    /<file url="https:\/\/static\.us\.edusercontent\.com\/files\/doc\.pdf" filename="doc\.pdf"\/>/,
  );

  // User edits typo and saves
  const editedMd = md.replace("Thanks!", "Thank you!");
  const roundTripped = markdownToEdXml(editedMd);

  assert.match(roundTripped, /<paragraph>Thank you!<\/paragraph>/);
  assert.match(
    roundTripped,
    /<figure><image src="https:\/\/static\.us\.edusercontent\.com\/files\/abc" width="800" height="600"\/><\/figure>/,
  );
  assert.match(
    roundTripped,
    /<file url="https:\/\/static\.us\.edusercontent\.com\/files\/doc\.pdf" filename="doc\.pdf"\/>/,
  );
});

test("edXmlToMarkdown handles headings with both level and number attributes, snippets, and callouts", () => {
  const { edXmlToMarkdown } = loadEdDocument();

  const xml =
    '<document version="2.0">' +
    '<heading number="2">Section</heading>' +
    "<paragraph>Use <code>foo()</code> for <bold>fast</bold> results.</paragraph>" +
    '<snippet language="ts" runnable="false"><snippet-file>const x = 1;</snippet-file></snippet>' +
    '<callout type="info"><paragraph>Heads up</paragraph></callout>' +
    "</document>";

  const md = edXmlToMarkdown(xml);
  assert.equal(
    md,
    [
      "## Section",
      "Use `foo()` for **fast** results.",
      "```ts\nconst x = 1;\n```",
      ":::info\nHeads up\n:::",
    ].join("\n\n"),
  );
});

test("parseEdXmlToAst output renders cleanly with renderXmlNode for live preview", () => {
  const { markdownToEdXml, parseEdXmlToAst } = loadEdDocument();
  const { renderXmlNode } = loadRenderXml();

  const xml = markdownToEdXml(
    "## Preview Title\n\nCheck **this** and `inline()`.\n\n:::info\nCallout text\n:::",
  );
  const ast = parseEdXmlToAst(xml);
  assert.ok(ast);
  assert.equal(ast.tag, "document");

  let renderer;
  act(() => {
    renderer = create(renderXmlNode(ast, "preview", 1, { courseId: 42 }));
  });
  const tree = renderer.toJSON();
  const text = collectText(tree);
  assert.match(text, /Preview Title/);
  assert.match(text, /Check this and inline\(\)\./);
  assert.match(text, /Callout text/);
});

test("edXmlToPlaintext, isValidEdXml, and hasMeaningfulContent handle edge cases", () => {
  const { edXmlToPlaintext, isValidEdXml, hasMeaningfulContent } =
    loadEdDocument();

  assert.equal(
    edXmlToPlaintext(
      '<document version="2.0"><paragraph>Hello &amp; <bold>world</bold></paragraph></document>',
    ),
    "Hello & world",
  );

  assert.equal(
    isValidEdXml(
      '<document version="2.0"><paragraph>ok</paragraph></document>',
    ),
    true,
  );
  assert.equal(isValidEdXml("<paragraph>missing root</paragraph>"), false);
  assert.equal(isValidEdXml("plain text"), false);

  assert.equal(hasMeaningfulContent("   ", "markdown"), false);
  assert.equal(hasMeaningfulContent("hi", "markdown"), true);
  assert.equal(
    hasMeaningfulContent(
      '<document version="2.0"><paragraph></paragraph></document>',
      "xml",
    ),
    false,
  );
  assert.equal(
    hasMeaningfulContent(
      '<document version="2.0"><figure><image src="https://example.com/a.png"/></figure></document>',
      "xml",
    ),
    true,
  );
});
