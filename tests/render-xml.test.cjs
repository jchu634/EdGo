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

function loadReaderModules(overrides = {}) {
  const pushedRoutes = [];
  const openedLinks = [];
  const shownMenus = [];

  const readerMarkdown = loadTsModule("src/lib/readerMarkdown.ts");
  const markdownTheme = loadTsModule("src/lib/markdownTheme.ts");
  const markdownContent = loadTsModule("src/components/MarkdownContent.tsx", {
    "expo-router": {
      useRouter: () => ({ push: (route) => pushedRoutes.push(route) }),
    },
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
        React.createElement("EnrichedMarkdownText", props),
    },
    uniwind: { useUniwind: () => ({ theme: overrides.theme ?? "light" }) },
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
      useLinkTextContext: () => ({
        openLink: (url) => openedLinks.push(url),
        showMenu: (url) => shownMenus.push(url),
      }),
    },
  });

  const renderXml = loadTsModule("src/lib/renderXML.tsx", {
    "@/src/components/MarkdownContent": markdownContent,
    "@/src/lib/readerMarkdown": readerMarkdown,
  });

  return {
    ...renderXml,
    ...readerMarkdown,
    ...markdownTheme,
    MarkdownContent: markdownContent.default,
    READER_BLOCK_RENDERERS: markdownContent.READER_BLOCK_RENDERERS,
    pushedRoutes,
    openedLinks,
    shownMenus,
  };
}

test("renders blockquote with paragraph children in curved flatline card", () => {
  const { renderXmlNode } = loadReaderModules();
  const doc = {
    type: "document",
    tag: "document",
    attrs: {},
    children: [
      {
        type: "element",
        tag: "blockquote",
        attrs: {},
        children: [
          {
            type: "element",
            tag: "paragraph",
            attrs: {},
            children: [
              { type: "text", value: "Quoted " },
              {
                type: "element",
                tag: "bold",
                attrs: {},
                children: [{ type: "text", value: "text" }],
              },
            ],
          },
        ],
      },
    ],
  };

  let renderer;
  act(() => {
    renderer = create(renderXmlNode(doc));
  });

  const tree = renderer.toJSON();
  const quoteCard = tree.children[0];
  assert.equal(quoteCard.type, "View");
  assert.match(quoteCard.props.className, /ml-4/);
  assert.match(quoteCard.props.className, /rounded-l-sm rounded-r-2xl/);
  assert.equal(quoteCard.children[0].props.className.includes("w-1"), true);
  const mdNode = quoteCard.children[1].children[0];
  assert.equal(mdNode.type, "EnrichedMarkdownText");
  assert.equal(mdNode.props.markdown, "Quoted **text**");
  assert.equal(mdNode.props.flavor, "commonmark");
});

test("renders blockquote with direct inline children", () => {
  const { renderXmlNode } = loadReaderModules();
  const node = {
    type: "element",
    tag: "blockquote",
    attrs: {},
    children: [{ type: "text", value: "Direct quote" }],
  };

  let renderer;
  act(() => {
    renderer = create(renderXmlNode(node));
  });

  const tree = renderer.toJSON();
  const quoteCard = tree.children[0];
  const mdNode = quoteCard.children[1].children[0];
  assert.equal(mdNode.type, "EnrichedMarkdownText");
  assert.equal(mdNode.props.markdown, "Direct quote");
});

test("renders callouts with native EdGo card styling, caution octagon icon, and tinted text", () => {
  const { renderXmlNode } = loadReaderModules({ theme: "dark" });
  const cases = [
    ["info", "InfoIcon", "bg-blue-600 dark:bg-blue-500", "#eff6ff"],
    ["warning", "WarningIcon", "bg-amber-600 dark:bg-amber-500", "#fffbeb"],
    ["error", "WarningOctagonIcon", "bg-red-600 dark:bg-red-500", "#fef2f2"],
    [
      "success",
      "CheckCircleIcon",
      "bg-emerald-600 dark:bg-emerald-500",
      "#ecfdf5",
    ],
    [undefined, "InfoIcon", "bg-blue-600 dark:bg-blue-500", "#eff6ff"],
  ];

  for (const [type, expectedIcon, expectedEdge, expectedTextColor] of cases) {
    const node = {
      type: "element",
      tag: "callout",
      attrs: type ? { type } : {},
      children: [{ type: "text", value: "Callout message" }],
    };

    let renderer;
    act(() => {
      renderer = create(renderXmlNode(node));
    });

    const tree = renderer.toJSON();
    // Root wrapper View -> CalloutBlock View
    const calloutView = tree.children[0];
    assert.equal(calloutView.type, "View");
    const edgeView = calloutView.children[0];
    assert.match(edgeView.props.className, new RegExp(expectedEdge));
    assert.equal(edgeView.children[0].type, expectedIcon);

    const bodyView = calloutView.children[1];
    const mdNode = bodyView.children[0];
    assert.equal(mdNode.type, "EnrichedMarkdownText");
    assert.equal(mdNode.props.markdown, "Callout message");
    assert.equal(mdNode.props.markdownStyle.paragraph.color, expectedTextColor);
  }
});

test("omits bare marker on list-item that only wraps a nested list", () => {
  const { edXmlNodeToReaderMarkdown } = loadReaderModules();
  const listNode = {
    type: "element",
    tag: "list",
    attrs: { style: "bullet" },
    children: [
      {
        type: "element",
        tag: "list-item",
        attrs: {},
        children: [
          {
            type: "element",
            tag: "list",
            attrs: { style: "bullet" },
            children: [
              {
                type: "element",
                tag: "list-item",
                attrs: { value: "1" },
                children: [
                  {
                    type: "element",
                    tag: "paragraph",
                    attrs: {},
                    children: [{ type: "text", value: "Nested item" }],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        type: "element",
        tag: "list-item",
        attrs: { value: "1" },
        children: [
          {
            type: "element",
            tag: "paragraph",
            attrs: {},
            children: [{ type: "text", value: "Top-level item" }],
          },
        ],
      },
    ],
  };

  const md = edXmlNodeToReaderMarkdown(listNode);
  assert.equal(md, "  - Nested item\n- Top-level item");
});

test("auto-links plaintext emails in paragraphs without breaking explicit mailto links", () => {
  const { edXmlNodeToReaderMarkdown, splitEmails } = loadReaderModules();

  assert.deepEqual(
    structuredClone(
      splitEmails(
        "email Alice (alice.smith@example.edu) and Bob (bob.jones@example.edu) immediately.",
      ),
    ),
    [
      { kind: "text", text: "email Alice (" },
      {
        kind: "email",
        text: "alice.smith@example.edu",
        email: "alice.smith@example.edu",
      },
      { kind: "text", text: ") and Bob (" },
      {
        kind: "email",
        text: "bob.jones@example.edu",
        email: "bob.jones@example.edu",
      },
      { kind: "text", text: ") immediately." },
    ],
  );

  assert.deepEqual(
    structuredClone(splitEmails("Contact user@example.com.au.")),
    [
      { kind: "text", text: "Contact " },
      {
        kind: "email",
        text: "user@example.com.au",
        email: "user@example.com.au",
      },
      { kind: "text", text: "." },
    ],
  );

  const doc = {
    type: "document",
    tag: "document",
    attrs: {},
    children: [
      {
        type: "element",
        tag: "paragraph",
        attrs: {},
        children: [
          { type: "text", value: "email Alice (alice.smith@example.edu) and" },
          {
            type: "element",
            tag: "link",
            attrs: { href: "mailto:bob.jones@example.edu" },
            children: [{ type: "text", value: "bob.jones@example.edu" }],
          },
          { type: "text", value: "." },
        ],
      },
    ],
  };

  const md = edXmlNodeToReaderMarkdown(doc);
  assert.equal(
    md,
    "email Alice ([alice.smith@example.edu](mailto:alice.smith@example.edu)) and [bob.jones@example.edu](mailto:bob.jones@example.edu).",
  );
});

test("renders underline and bold together in paragraphs and list-items", () => {
  const { edXmlNodeToReaderMarkdown } = loadReaderModules();
  const doc = {
    type: "document",
    tag: "document",
    attrs: {},
    children: [
      {
        type: "element",
        tag: "paragraph",
        attrs: {},
        children: [
          { type: "text", value: "The workshop starts" },
          {
            type: "element",
            tag: "underline",
            attrs: {},
            children: [
              {
                type: "element",
                tag: "bold",
                attrs: {},
                children: [{ type: "text", value: "next Monday" }],
              },
            ],
          },
          { type: "text", value: "- bring a laptop" },
        ],
      },
      {
        type: "element",
        tag: "list",
        attrs: { style: "bullet" },
        children: [
          {
            type: "element",
            tag: "list-item",
            attrs: { value: "1" },
            children: [
              {
                type: "element",
                tag: "paragraph",
                attrs: {},
                children: [
                  { type: "text", value: "Participants" },
                  {
                    type: "element",
                    tag: "underline",
                    attrs: {},
                    children: [
                      {
                        type: "element",
                        tag: "bold",
                        attrs: {},
                        children: [{ type: "text", value: "should" }],
                      },
                    ],
                  },
                  { type: "text", value: "register in advance." },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  const md = edXmlNodeToReaderMarkdown(doc);
  assert.equal(
    md,
    "The workshop starts _**next Monday**_ - bring a laptop\n\n- Participants _**should**_ register in advance.",
  );
});

test("avoids spurious spaces before closing punctuation and after opening punctuation", () => {
  const { edXmlNodeToReaderMarkdown } = loadReaderModules();
  const doc = {
    type: "document",
    tag: "document",
    attrs: {},
    children: [
      {
        type: "element",
        tag: "paragraph",
        attrs: {},
        children: [
          { type: "text", value: "When you spot a" },
          {
            type: "element",
            tag: "bold",
            attrs: {},
            children: [{ type: "text", value: "minor typo" }],
          },
          { type: "text", value: ", open the" },
          {
            type: "element",
            tag: "link",
            attrs: { href: "https://example.com/form" },
            children: [{ type: "text", value: "feedback page" }],
          },
          { type: "text", value: "before" },
          {
            type: "element",
            tag: "bold",
            attrs: {},
            children: [{ type: "text", value: "noon on Tuesday" }],
          },
          { type: "text", value: ". Updates post daily." },
        ],
      },
      {
        type: "element",
        tag: "paragraph",
        attrs: {},
        children: [
          { type: "text", value: 'Label it "' },
          {
            type: "element",
            tag: "italic",
            attrs: {},
            children: [{ type: "text", value: "draft" }],
          },
          { type: "text", value: '" (see:' },
          {
            type: "element",
            tag: "bold",
            attrs: {},
            children: [{ type: "text", value: "help desk" }],
          },
          { type: "text", value: "at" },
          {
            type: "element",
            tag: "link",
            attrs: { href: "mailto:help@example.edu" },
            children: [{ type: "text", value: "help@example.edu" }],
          },
          { type: "text", value: ")." },
        ],
      },
    ],
  };

  const md = edXmlNodeToReaderMarkdown(doc);
  assert.equal(
    md,
    'When you spot a **minor typo**, open the [feedback page](https://example.com/form) before **noon on Tuesday**. Updates post daily.\n\nLabel it "*draft*" (see: **help desk** at [help@example.edu](mailto:help@example.edu)).',
  );
});

test("does not partially auto-link emails preceded by non-delimiter characters", () => {
  const { splitEmails } = loadReaderModules();
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        splitEmails("Contact o'brien@example.edu or ssh://git@github.com"),
      ),
    ),
    [
      {
        kind: "text",
        text: "Contact o'brien@example.edu or ssh://git@github.com",
      },
    ],
  );
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        splitEmails("Email (alice@example.edu) or bob@example.edu"),
      ),
    ),
    [
      { kind: "text", text: "Email (" },
      { kind: "email", text: "alice@example.edu", email: "alice@example.edu" },
      { kind: "text", text: ") or " },
      { kind: "email", text: "bob@example.edu", email: "bob@example.edu" },
    ],
  );
});

test("auto-links plaintext http and https URLs and #thread refs without breaking explicit links", () => {
  const { renderXmlNode, splitLinks, pushedRoutes, openedLinks, shownMenus } =
    loadReaderModules();

  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        splitLinks(
          "Visit https://example.com/docs and (http://localhost:3000/test), or see https://en.wikipedia.org/wiki/Foo_(bar)!",
        ),
      ),
    ),
    [
      { kind: "text", text: "Visit " },
      {
        kind: "link",
        text: "https://example.com/docs",
        url: "https://example.com/docs",
      },
      { kind: "text", text: " and (" },
      {
        kind: "link",
        text: "http://localhost:3000/test",
        url: "http://localhost:3000/test",
      },
      { kind: "text", text: "), or see " },
      {
        kind: "link",
        text: "https://en.wikipedia.org/wiki/Foo_(bar)",
        url: "https://en.wikipedia.org/wiki/Foo_(bar)",
      },
      { kind: "text", text: "!" },
    ],
  );

  const doc = {
    type: "document",
    tag: "document",
    attrs: {},
    children: [
      {
        type: "element",
        tag: "paragraph",
        attrs: {},
        children: [
          {
            type: "text",
            value: "See #42 and https://example.com/path/@user#12 and",
          },
          {
            type: "element",
            tag: "link",
            attrs: { href: "https://explicit.example.com" },
            children: [{ type: "text", value: "explicit link" }],
          },
          { type: "text", value: "." },
        ],
      },
    ],
  };

  let renderer;
  act(() => {
    renderer = create(
      renderXmlNode(doc, "doc-0", 1, { courseId: 7, maxThreadNumber: 100 }),
    );
  });

  const tree = renderer.toJSON();
  assert.equal(
    tree.props.markdown,
    "See [#42](edgo-thread://7/42) and [https://example.com/path/@user#12](https://example.com/path/@user#12) and [explicit link](https://explicit.example.com).",
  );

  // Verify onLinkPress routes #thread refs internally and opens web URLs via LinkTextContext
  tree.props.onLinkPress({ url: "edgo-thread://7/42" });
  tree.props.onLinkPress({ url: "https://explicit.example.com" });
  tree.props.onLinkLongPress({ url: "edgo-thread://7/42" });
  tree.props.onLinkLongPress({ url: "https://explicit.example.com" });

  assert.deepEqual(pushedRoutes, ["/courses/7/42"]);
  assert.deepEqual(openedLinks, ["https://explicit.example.com"]);
  assert.deepEqual(shownMenus, ["https://explicit.example.com"]);
});

test("handles link autodetection edge cases: host validation, quotes, CJK, zero-width chars, and comma-separated URLs", () => {
  const { splitLinks } = loadReaderModules();

  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        splitLinks(
          "Bad: https://?q https:///path/x https://:8080/x https://.a/x https://user@/x",
        ),
      ),
    ),
    [
      {
        kind: "text",
        text: "Bad: https://?q https:///path/x https://:8080/x https://.a/x https://user@/x",
      },
    ],
  );

  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        splitLinks("见https://example.com。和「https://example.org/x」…"),
      ),
    ),
    [
      { kind: "text", text: "见" },
      { kind: "link", text: "https://example.com", url: "https://example.com" },
      { kind: "text", text: "。和「" },
      {
        kind: "link",
        text: "https://example.org/x",
        url: "https://example.org/x",
      },
      { kind: "text", text: "」…" },
    ],
  );

  assert.deepEqual(
    JSON.parse(
      JSON.stringify(splitLinks("Link: https://example.com\u200Bnext")),
    ),
    [
      { kind: "text", text: "Link: " },
      { kind: "link", text: "https://example.com", url: "https://example.com" },
      { kind: "text", text: "\u200Bnext" },
    ],
  );

  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        splitLinks(
          "https://a.com,https://b.com and https://maps.example.com/@37.7,-122.4",
        ),
      ),
    ),
    [
      { kind: "link", text: "https://a.com", url: "https://a.com" },
      { kind: "text", text: "," },
      { kind: "link", text: "https://b.com", url: "https://b.com" },
      { kind: "text", text: " and " },
      {
        kind: "link",
        text: "https://maps.example.com/@37.7,-122.4",
        url: "https://maps.example.com/@37.7,-122.4",
      },
    ],
  );
});

test("READER_BLOCK_RENDERERS replaces runnable code blocks, images, files, videos, and web-snippets with native EdGo components", () => {
  const { edXmlNodeToReaderMarkdown, READER_BLOCK_RENDERERS, needsGfmFlavor } =
    loadReaderModules();

  const snippetNode = {
    type: "element",
    tag: "snippet",
    attrs: { language: "py", runnable: "true", "line-numbers": "true" },
    children: [
      {
        type: "element",
        tag: "snippet-file",
        attrs: {},
        children: [{ type: "text", value: "print(1 + 2)" }],
      },
    ],
  };

  const md = edXmlNodeToReaderMarkdown(snippetNode);
  assert.equal(md, "```py~rl\nprint(1 + 2)\n```");
  assert.equal(needsGfmFlavor(md), true);

  const codeEl = READER_BLOCK_RENDERERS.code({
    id: "b1",
    kind: "code",
    placement: "root",
    language: "py~rl",
    code: "print(1 + 2)",
    isComplete: true,
  });
  assert.equal(codeEl.type, "CodeBlock");
  assert.equal(codeEl.props.lang, "py");
  assert.equal(codeEl.props.runnable, true);
  assert.equal(codeEl.props.lineNumbers, true);

  const imgEl = READER_BLOCK_RENDERERS.image({
    id: "b2",
    kind: "image",
    placement: "root",
    url: "https://static.edusercontent.com/a.png",
    altText: "",
    title: "ed-img:800x400",
    occurrenceId: "o1",
  });
  assert.equal(imgEl.type, "ContentImage");
  assert.equal(imgEl.props.aspectRatio, 2);

  const fileEl = READER_BLOCK_RENDERERS.link({
    id: "b3",
    kind: "link",
    placement: "root",
    url: "https://static.edusercontent.com/hw.pdf",
    label: "hw.pdf",
    title: "ed-file",
  });
  assert.equal(fileEl.type, "FileComponent");
  assert.equal(fileEl.props.node.attrs.filename, "hw.pdf");

  const videoEl = READER_BLOCK_RENDERERS.link({
    id: "b4",
    kind: "link",
    placement: "root",
    url: "https://youtu.be/dQw4w9WgXcQ",
    label: "Video",
    title: "ed-video:1600x900",
  });
  assert.equal(videoEl.type, "VideoComponent");
  assert.equal(videoEl.props.node.attrs.width, "1600");

  const webEl = READER_BLOCK_RENDERERS.link({
    id: "b5",
    kind: "link",
    placement: "root",
    url: "https://edstem.org",
    label: "Web snippet",
    title: "ed-web-snippet",
  });
  assert.equal(webEl.type, "WebSnippetComponent");

  // Ordinary standalone links stay native (renderer returns undefined)
  const regularLink = READER_BLOCK_RENDERERS.link({
    id: "b6",
    kind: "link",
    placement: "root",
    url: "https://example.com",
    label: "Example",
    title: "",
  });
  assert.equal(regularLink, undefined);
});

test("renders display and inline LaTeX as single-line $$...$$ and $...$ with transparent math background", () => {
  const {
    edXmlNodeToReaderMarkdown,
    getReaderMarkdownStyle,
    needsGfmFlavor,
    renderXmlNode,
  } = loadReaderModules({ theme: "dark" });

  // Single-line and multi-line display math must never have leading/internal newlines
  // (Android MarkdownSegment.kt reads only child.children.first().content).
  const doc = {
    type: "document",
    tag: "document",
    attrs: {},
    children: [
      {
        type: "element",
        tag: "paragraph",
        attrs: {},
        children: [
          { type: "text", value: "Given" },
          {
            type: "element",
            tag: "math",
            attrs: {},
            children: [{ type: "text", value: "x = 2" }],
          },
          { type: "text", value: ", compute:" },
        ],
      },
      {
        type: "element",
        tag: "math",
        attrs: {},
        children: [
          {
            type: "text",
            value: "\\begin{aligned}\na &= 1 \\\\\nb &= 2\n\\end{aligned}",
          },
        ],
      },
    ],
  };

  const md = edXmlNodeToReaderMarkdown(doc);
  assert.equal(
    md,
    "Given $x = 2$, compute:\n\n$$\\begin{aligned} a &= 1 \\\\ b &= 2 \\end{aligned}$$",
  );
  assert.equal(md.includes("$$\n"), false);
  assert.equal(needsGfmFlavor(md), true);

  let renderer;
  act(() => {
    renderer = create(renderXmlNode(doc));
  });
  const tree = renderer.toJSON();
  assert.equal(tree.type, "EnrichedMarkdownText");
  assert.equal(tree.props.flavor, "github");
  assert.equal(tree.props.markdownStyle.math.backgroundColor, "transparent");
  assert.equal(
    getReaderMarkdownStyle(false).math.backgroundColor,
    "transparent",
  );
  assert.equal(
    getReaderMarkdownStyle(true).math.backgroundColor,
    "transparent",
  );
});

test("wraps block <spoiler> containers in SpoilerText so lists, headings, code, and math stay intact", () => {
  const { edXmlNodeToReaderMarkdown, renderXmlNode } = loadReaderModules();

  const doc = {
    type: "document",
    tag: "document",
    attrs: {},
    children: [
      {
        type: "element",
        tag: "paragraph",
        attrs: {},
        children: [{ type: "text", value: "Before spoiler" }],
      },
      {
        type: "element",
        tag: "spoiler",
        attrs: {},
        children: [
          {
            type: "element",
            tag: "heading",
            attrs: { level: "2" },
            children: [{ type: "text", value: "Hint" }],
          },
          {
            type: "element",
            tag: "list",
            attrs: { style: "bullet" },
            children: [
              {
                type: "element",
                tag: "list-item",
                attrs: {},
                children: [
                  {
                    type: "element",
                    tag: "paragraph",
                    attrs: {},
                    children: [{ type: "text", value: "First step" }],
                  },
                ],
              },
            ],
          },
          {
            type: "element",
            tag: "math",
            attrs: {},
            children: [{ type: "text", value: "E = mc^2" }],
          },
        ],
      },
      {
        type: "element",
        tag: "paragraph",
        attrs: {},
        children: [{ type: "text", value: "After spoiler" }],
      },
    ],
  };

  let renderer;
  act(() => {
    renderer = create(renderXmlNode(doc));
  });
  const tree = renderer.toJSON();
  assert.equal(tree.type, "View");
  assert.equal(tree.children.length, 3);
  assert.equal(tree.children[0].type, "EnrichedMarkdownText");
  assert.equal(tree.children[0].props.markdown, "Before spoiler");

  assert.equal(tree.children[1].type, "SpoilerText");
  const innerMarkdown = tree.children[1].children[0];
  assert.equal(innerMarkdown.type, "EnrichedMarkdownText");
  assert.equal(innerMarkdown.props.flavor, "github");
  assert.equal(
    innerMarkdown.props.markdown,
    "## Hint\n\n- First step\n\n$$E = mc^2$$",
  );

  assert.equal(tree.children[2].type, "EnrichedMarkdownText");
  assert.equal(tree.children[2].props.markdown, "After spoiler");

  // Also verify nested spoiler fallback never wraps block prefixes like `- ` or `## `
  const nestedSpoiler = {
    type: "element",
    tag: "blockquote",
    attrs: {},
    children: [doc.children[1]],
  };
  const nestedMd = edXmlNodeToReaderMarkdown(nestedSpoiler);
  assert.equal(nestedMd.includes("||- "), false);
  assert.equal(nestedMd.includes("||## "), false);
  assert.equal(nestedMd.includes("||$$"), false);
  assert.equal(
    nestedMd,
    "> ## ||Hint||\n>\n> - ||First step||\n>\n> $$E = mc^2$$",
  );
});

test("unwraps react-native-turboxml double-wrapped <document> so spoilers use SpoilerText blur and body text stays 14px", () => {
  const { getReaderMarkdownStyle, renderXmlNode } = loadReaderModules();

  // TurboxmlModule wraps the root <document> element inside an outer document node
  const turboXmlAst = {
    type: "document",
    tag: "document",
    attrs: { version: "2.0" },
    children: [
      {
        type: "element",
        tag: "document",
        attrs: { version: "2.0" },
        children: [
          {
            type: "element",
            tag: "spoiler",
            attrs: {},
            children: [
              {
                type: "element",
                tag: "paragraph",
                attrs: {},
                children: [{ type: "text", value: "SpoilerTextTest" }],
              },
              {
                type: "element",
                tag: "list",
                attrs: { style: "bullet" },
                children: [
                  {
                    type: "element",
                    tag: "list-item",
                    attrs: {},
                    children: [
                      {
                        type: "element",
                        tag: "paragraph",
                        attrs: {},
                        children: [{ type: "text", value: "1" }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: "element",
            tag: "paragraph",
            attrs: {},
            children: [{ type: "text", value: "NonSpoilerTextTest" }],
          },
        ],
      },
    ],
  };

  let renderer;
  act(() => {
    renderer = create(renderXmlNode(turboXmlAst));
  });
  const tree = renderer.toJSON();
  assert.equal(tree.type, "View");
  assert.equal(tree.children.length, 2);
  assert.equal(tree.children[0].type, "SpoilerText");
  assert.equal(
    tree.children[0].children[0].props.markdown,
    "SpoilerTextTest\n\n- 1",
  );
  assert.equal(tree.children[1].type, "EnrichedMarkdownText");
  assert.equal(tree.children[1].props.markdown, "NonSpoilerTextTest");

  const style = getReaderMarkdownStyle(true);
  assert.equal(style.paragraph.fontSize, 14);
  assert.equal(style.paragraph.lineHeight, 16);
  assert.equal(style.list.fontSize, 14);
  assert.equal(style.list.lineHeight, 16);
  assert.equal(style.blockquote.fontSize, 14);
  assert.equal(style.code.borderColor, "transparent");
  // Headings use real Rokkitt_700Bold with normal weight so Android TextSpan
  // doesn't search for a non-existent _bold suffix and fall back to Roboto.
  for (const key of ["h1", "h2", "h3", "h4"]) {
    assert.equal(style[key].fontFamily, "Rokkitt_700Bold");
    assert.equal(style[key].fontWeight, "normal");
  }
  // Strong and em use real bundled Rokkitt weight/italic fonts (combined via patch)
  assert.equal(style.strong.fontFamily, "Rokkitt_700Bold");
  assert.equal(style.strong.fontWeight, "normal");
  assert.equal(style.em.fontFamily, "Rokkitt_400Regular_Italic");
  assert.equal(style.em.fontStyle, "normal");
  assert.equal(style.list.gapWidth, 10);
  assert.equal(style.list.itemSpacing, 6);
});

test("merges shared italic/bold runs without colliding asterisks or trailing spaces", () => {
  const { edXmlNodeToReaderMarkdown } = loadReaderModules();

  // Mirrors the exact Ed XML shape produced in quotes where <italic> splits at <bold><italic>
  const quoteParagraph = {
    type: "element",
    tag: "paragraph",
    attrs: {},
    children: [
      {
        type: "element",
        tag: "italic",
        attrs: {},
        children: [{ type: "text", value: "“Students can request a mark" }],
      },
      {
        type: "element",
        tag: "bold",
        attrs: {},
        children: [
          {
            type: "element",
            tag: "italic",
            attrs: {},
            children: [{ type: "text", value: "due to an error" }],
          },
        ],
      },
      {
        type: "element",
        tag: "italic",
        attrs: {},
        children: [{ type: "text", value: ", or that they" }],
      },
      {
        type: "element",
        tag: "bold",
        attrs: {},
        children: [
          {
            type: "element",
            tag: "italic",
            attrs: {},
            children: [{ type: "text", value: "do not agree" }],
          },
        ],
      },
      {
        type: "element",
        tag: "italic",
        attrs: {},
        children: [{ type: "text", value: "”." }],
      },
    ],
  };

  const md = edXmlNodeToReaderMarkdown(quoteParagraph);
  assert.equal(
    md,
    "*“Students can request a mark **due to an error**, or that they **do not agree**”.*",
  );
  assert.equal(md.includes("****"), false);
  // Also verify leading/trailing whitespace inside marks is hoisted outside delimiters
  const spaced = {
    type: "element",
    tag: "paragraph",
    attrs: {},
    children: [
      {
        type: "element",
        tag: "italic",
        attrs: {},
        children: [{ type: "text", value: "hello " }],
      },
      {
        type: "element",
        tag: "bold",
        attrs: {},
        children: [{ type: "text", value: " world " }],
      },
    ],
  };
  assert.equal(edXmlNodeToReaderMarkdown(spaced), "*hello*  **world** ");
});

test("preserves indentation for quote blocks and leading nested-list-only bullet items", () => {
  const { renderXmlNode } = loadReaderModules();

  const doc = {
    type: "document",
    tag: "document",
    attrs: {},
    children: [
      {
        type: "element",
        tag: "list",
        attrs: { style: "bullet" },
        children: [
          {
            type: "element",
            tag: "list-item",
            attrs: {},
            children: [
              {
                type: "element",
                tag: "paragraph",
                attrs: {},
                children: [{ type: "text", value: "Section 5.1 states that:" }],
              },
            ],
          },
        ],
      },
      {
        type: "element",
        tag: "blockquote",
        attrs: {},
        children: [
          {
            type: "element",
            tag: "paragraph",
            attrs: {},
            children: [{ type: "text", value: "Quoted policy." }],
          },
        ],
      },
      {
        type: "element",
        tag: "list",
        attrs: { style: "bullet" },
        children: [
          {
            type: "element",
            tag: "list-item",
            attrs: {},
            children: [
              {
                type: "element",
                tag: "list",
                attrs: { style: "bullet" },
                children: [
                  {
                    type: "element",
                    tag: "list-item",
                    attrs: {},
                    children: [
                      {
                        type: "element",
                        tag: "paragraph",
                        attrs: {},
                        children: [{ type: "text", value: "Therefore..." }],
                      },
                    ],
                  },
                  {
                    type: "element",
                    tag: "list-item",
                    attrs: {},
                    children: [
                      {
                        type: "element",
                        tag: "paragraph",
                        attrs: {},
                        children: [{ type: "text", value: "Please also..." }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: "element",
            tag: "list-item",
            attrs: {},
            children: [
              {
                type: "element",
                tag: "paragraph",
                attrs: {},
                children: [{ type: "text", value: "If you have questions..." }],
              },
            ],
          },
        ],
      },
    ],
  };

  let renderer;
  act(() => {
    renderer = create(renderXmlNode(doc));
  });

  const tree = renderer.toJSON();
  assert.equal(tree.type, "View");
  assert.equal(tree.children.length, 4);
  // 0: top-level Section 5.1 bullet
  assert.equal(tree.children[0].props.markdown, "- Section 5.1 states that:");
  // 1: indented curved-flatline quote card
  assert.match(tree.children[1].props.className, /ml-4/);
  assert.match(tree.children[1].props.className, /rounded-l-sm rounded-r-2xl/);
  // 2: leading nested-list-only bullets stay indented (ml-4)
  assert.equal(tree.children[2].type, "View");
  assert.equal(tree.children[2].props.className, "ml-4");
  assert.equal(
    tree.children[2].children[0].props.markdown,
    "- Therefore...\n- Please also...",
  );
  // 3: subsequent normal bullet returns to top level
  assert.equal(tree.children[3].props.markdown, "- If you have questions...");
});
