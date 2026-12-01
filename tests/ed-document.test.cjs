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
    __DEV__: false,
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
  const readerMarkdown = loadTsModule("src/lib/readerMarkdown.ts");
  const markdownTheme = loadTsModule("src/lib/markdownTheme.ts");
  const markdownContent = loadTsModule("src/components/MarkdownContent.tsx", {
    "expo-router": { useRouter: () => ({ push: () => {} }) },
    "phosphor-react-native": {
      CheckCircleIcon: (props) => React.createElement("CheckCircleIcon", props),
      InfoIcon: (props) => React.createElement("InfoIcon", props),
      WarningIcon: (props) => React.createElement("WarningIcon", props),
      WarningOctagonIcon: (props) =>
        React.createElement("WarningOctagonIcon", props),
    },
    "react-native": {
      View: (props) => React.createElement("View", props),
    },
    "react-native-enriched-markdown": {
      EnrichedMarkdownText: (props) =>
        React.createElement("EnrichedMarkdownText", props, props.markdown),
    },
    uniwind: { useUniwind: () => ({ theme: "light" }) },
    "@/src/components/CodeBlock": { __esModule: true, default: "CodeBlock" },
    "@/src/components/ContentImage": {
      __esModule: true,
      default: "ContentImage",
    },
    "@/src/components/FileComponent": {
      __esModule: true,
      default: "FileComponent",
    },
    "@/src/components/SpoilerText": {
      __esModule: true,
      default: (props) => React.createElement("SpoilerText", props),
    },
    "@/src/components/VideoComponent": {
      __esModule: true,
      default: "VideoComponent",
    },
    "@/src/components/WebSnippetComponent": {
      __esModule: true,
      default: "WebSnippetComponent",
    },
    "@/src/lib/markdownTheme": markdownTheme,
    "@/src/lib/readerMarkdown": readerMarkdown,
    "@/src/providers/modalProvider": {
      useLinkTextContext: () => ({ openLink: () => {}, showMenu: () => {} }),
    },
  });

  return loadTsModule("src/lib/renderXML.tsx", {
    "@/src/components/MarkdownContent": markdownContent,
    "@/src/lib/readerMarkdown": readerMarkdown,
  });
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
    /<snippet language="python" runnable="false"><snippet-file id="code">print\(&apos;hi &lt;world&gt;&apos;\)<\/snippet-file><\/snippet>/,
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
      "> [!NOTE]\n> Heads up",
    ].join("\n\n"),
  );
});

test("markdownToEdXml supports enriched markdown underline (_text_), admonitions, spoilers (||text||), and preserves snake_case", () => {
  const { markdownToEdXml, edXmlToMarkdown } = loadEdDocument();

  const md = [
    "Use _underlined text_ with my_var_name and ||secret||.",
    "",
    "> [!WARNING]",
    "> Watch closely!",
    "",
    "||Whole line spoiler||",
    "",
    "$$a^2 + b^2 = c^2$$",
  ].join("\n");

  const xml = markdownToEdXml(md);
  assert.match(xml, /<underline>underlined text<\/underline>/);
  assert.match(xml, /my_var_name/);
  assert.doesNotMatch(xml, /<underline>var<\/underline>/);
  assert.match(
    xml,
    /<callout type="warning"><paragraph>Watch closely!<\/paragraph><\/callout>/,
  );
  assert.match(
    xml,
    /<spoiler><paragraph>Whole line spoiler<\/paragraph><\/spoiler>/,
  );
  assert.match(xml, /<math>a\^2 \+ b\^2 = c\^2<\/math>/);

  const backToMd = edXmlToMarkdown(xml);
  assert.match(backToMd, /_underlined text_/);
  assert.match(backToMd, /> \[!WARNING\]\n> Watch closely!/);
  assert.match(backToMd, /\|\|Whole line spoiler\|\|/);
});

test("parseEdXmlToAst output renders cleanly with renderXmlNode via EnrichedMarkdownText", () => {
  const { markdownToEdXml, parseEdXmlToAst } = loadEdDocument();
  const { renderXmlNode } = loadRenderXml();

  const xml = markdownToEdXml(
    "## Preview Title\n\nCheck **this** and `inline()`.\n\n> [!NOTE]\n> Callout text",
  );
  const ast = parseEdXmlToAst(xml);
  assert.ok(ast);
  assert.equal(ast.tag, "document");

  let renderer;
  act(() => {
    renderer = create(renderXmlNode(ast, "preview", 1, { courseId: 42 }));
  });
  const tree = renderer.toJSON();
  assert.equal(tree.type, "View");
  assert.equal(tree.children.length, 2);
  assert.equal(tree.children[0].type, "EnrichedMarkdownText");
  assert.match(tree.children[0].props.markdown, /## Preview Title/);
  assert.match(
    tree.children[0].props.markdown,
    /Check \*\*this\*\* and `inline\(\)`\./,
  );
  // Second child is the native EdGo callout card wrapping EnrichedMarkdownText
  assert.equal(tree.children[1].type, "View");
  assert.equal(tree.children[1].children[0].children[0].type, "InfoIcon");
  assert.equal(
    tree.children[1].children[1].children[0].props.markdown,
    "Callout text",
  );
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

test("edXmlToMarkdown and markdownToEdXml round-trip runnable/line-numbers snippets and multi-line web snippets", () => {
  const {
    edXmlToMarkdown,
    markdownToEdXml,
    parseEdXmlToAst,
    extractWebSnippetData,
  } = loadEdDocument();

  const originalXml =
    '<document version="2.0">' +
    '<snippet language="py" runnable="true" line-numbers="true"><snippet-file id="code">def test():\n    print("test")\ntest()</snippet-file></snippet>' +
    '<web-snippet layout="compact" default-tab="preview">' +
    '<web-snippet-file language="html">&lt;h1 id="message"&gt;Hi&lt;/h1&gt;\n&lt;p&gt;Body&lt;/p&gt;</web-snippet-file>' +
    '<web-snippet-file language="css">body {\n  margin: 0;\n}</web-snippet-file>' +
    '<web-snippet-file language="js">console.log("THIS RAN");</web-snippet-file>' +
    "</web-snippet>" +
    "</document>";

  const md = edXmlToMarkdown(originalXml);
  assert.match(
    md,
    /```py~rl\ndef test\(\):\n {4}print\("test"\)\ntest\(\)\n```/,
  );
  assert.match(md, /<web-snippet layout="compact" default-tab="preview">/);

  const roundTripped = markdownToEdXml(md);
  assert.match(
    roundTripped,
    /<snippet language="py" runnable="true" line-numbers="true"><snippet-file id="code">def test\(\):/,
  );

  const ast = parseEdXmlToAst(roundTripped);
  const wsNode = ast.children.find(
    (c) => c.type === "element" && c.tag === "web-snippet",
  );
  assert.ok(wsNode);
  const data = extractWebSnippetData(wsNode);
  assert.equal(data.html, '<h1 id="message">Hi</h1>\n<p>Body</p>');
  assert.equal(data.css, "body {\n  margin: 0;\n}");
  assert.equal(data.js, 'console.log("THIS RAN");');
  assert.deepEqual(structuredClone(data.attrs), {
    layout: "compact",
    "default-tab": "preview",
  });
});

test("edXmlToMarkdown produces valid CommonMark for adjacent/trailing-space emphasis and spoiler lists, and markdownToEdXml parses ***bold+italic***", () => {
  const { edXmlToMarkdown, markdownToEdXml } = loadEdDocument();

  const xml =
    '<document version="2.0">' +
    "<spoiler>" +
    '<paragraph>SpoilerTextTest <bold>a </bold><italic>b</italic><italic><bold> </bold></italic><underline>c </underline><code><bold>d</bold></code><link href="test.com"><code><bold>e</bold></code></link></paragraph>' +
    '<list style="bullet"><list-item><paragraph>1</paragraph></list-item></list>' +
    '<list style="number"><list-item><paragraph>2</paragraph></list-item></list>' +
    "</spoiler>" +
    '<paragraph>NonSpoilerTextTest <bold>a </bold><italic><bold>b </bold></italic><underline><bold>c</bold></underline><code><bold>d</bold></code><link href="test.com"><code><bold>e</bold></code></link></paragraph>' +
    "</document>";

  const md = edXmlToMarkdown(xml);
  // Spaces moved outside emphasis delimiters, no colliding `*****` runs, spoiler lists keep list markers outside `||`
  assert.doesNotMatch(md, /\*\*\*/);
  assert.match(md, /\*\*a\*\* \*b\* _c_/);
  assert.match(md, /- \|\|1\|\|/);
  assert.match(md, /1\. \|\|2\|\|/);
  assert.match(md, /NonSpoilerTextTest \*\*a \*b\* _c_\*\*/);

  // Triple-asterisk bold+italic round-trips cleanly
  const roundTripped = markdownToEdXml("Mix ***both*** and **a *b* _c_**");
  assert.match(roundTripped, /<bold><italic>both<\/italic><\/bold>/);
  assert.match(
    roundTripped,
    /<bold>a <italic>b<\/italic> <underline>c<\/underline><\/bold>/,
  );
});

test("edXmlToMarkdown and markdownToEdXml round-trip a single spoiler block containing paragraphs, lists, and headings", () => {
  const { edXmlToMarkdown, markdownToEdXml } = loadEdDocument();

  const originalXml =
    '<document version="2.0">' +
    "<spoiler>" +
    '<heading level="2">Hidden Section</heading>' +
    "<paragraph>Intro text</paragraph>" +
    '<list style="bullet"><list-item><paragraph>Bullet one</paragraph></list-item><list-item><paragraph>Bullet two</paragraph></list-item></list>' +
    '<list style="number"><list-item><paragraph>Step 1</paragraph></list-item><list-item><paragraph>Step 2</paragraph></list-item></list>' +
    "</spoiler>" +
    "<paragraph>Visible after</paragraph>" +
    "</document>";

  const md = edXmlToMarkdown(originalXml);
  const roundTripped = markdownToEdXml(md);

  assert.equal(roundTripped, originalXml);

  // Partial spoiler inside a normal list item stays inline rather than wrapping the whole list
  const mixedListXml = markdownToEdXml("- Normal item\n- ||Hidden item||");
  assert.equal(
    mixedListXml,
    '<document version="2.0"><list style="bullet"><list-item><paragraph>Normal item</paragraph></list-item><list-item><paragraph><spoiler>Hidden item</spoiler></paragraph></list-item></list></document>',
  );
});
