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

function loadWebSnippetModules({ theme = "light" } = {}) {
  const reactNative = {
    Modal: "Modal",
    Platform: { OS: "ios" },
    Pressable: "Pressable",
    ScrollView: "ScrollView",
    Text: "Text",
    TextInput: "TextInput",
    View: "View",
  };
  const uniwind = { useUniwind: () => ({ theme }) };
  const phosphor = new Proxy(
    {},
    {
      get(_target, prop) {
        return (props) => React.createElement(String(prop), props);
      },
    },
  );
  const markdownTheme = loadTsModule("src/lib/markdownTheme.ts");
  const webSnippetSandbox = loadTsModule("src/lib/webSnippetSandbox.ts");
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
  const edDocument = loadTsModule("src/lib/edDocument.ts", {
    "react-native-turboxml": { parse: () => null },
  });
  const webSnippetComponent = loadTsModule(
    "src/components/WebSnippetComponent.tsx",
    {
      "react-native": reactNative,
      "@/src/components/WebSnippetEditorBlock": webSnippetEditorBlock,
      "@/src/lib/edDocument": edDocument,
      "@/src/lib/webSnippetSandbox": webSnippetSandbox,
    },
  );
  const readerMarkdown = loadTsModule("src/lib/readerMarkdown.ts");
  const markdownContent = loadTsModule("src/components/MarkdownContent.tsx", {
    "expo-router": { useRouter: () => ({ push: () => {} }) },
    "phosphor-react-native": phosphor,
    "react-native": reactNative,
    "react-native-enriched-markdown": {
      EnrichedMarkdownText: "EnrichedMarkdownText",
    },
    uniwind,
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
      default: "SpoilerText",
    },
    "@/src/components/VideoComponent": {
      __esModule: true,
      default: "VideoComponent",
    },
    "@/src/components/WebSnippetComponent": webSnippetComponent,
    "@/src/lib/markdownTheme": markdownTheme,
    "@/src/lib/readerMarkdown": readerMarkdown,
    "@/src/providers/modalProvider": {
      useLinkTextContext: () => ({ openLink: () => {}, showMenu: () => {} }),
    },
  });

  return {
    webSnippetSandbox,
    webSnippetEditorBlock,
    webSnippetComponent,
    readerMarkdown,
    markdownContent,
  };
}

test("webSnippetSandbox enforces strict iframe sandbox, offline CSP, storage shim, and breakout-safe serialization", () => {
  const { webSnippetSandbox } = loadWebSnippetModules();
  const {
    WEB_SNIPPET_IFRAME_SANDBOX,
    WEB_SNIPPET_INNER_CSP,
    buildWebSnippetInnerHtml,
    buildWebSnippetHostHtml,
    isAllowedWebSnippetNavigationUrl,
    resolveWebSnippetDefaultTab,
  } = webSnippetSandbox;

  // Sandbox permissions: strictly allow-scripts + allow-forms only
  assert.equal(WEB_SNIPPET_IFRAME_SANDBOX, "allow-scripts allow-forms");
  assert.doesNotMatch(WEB_SNIPPET_IFRAME_SANDBOX, /allow-same-origin/);
  assert.doesNotMatch(WEB_SNIPPET_IFRAME_SANDBOX, /allow-popups/);
  assert.doesNotMatch(WEB_SNIPPET_IFRAME_SANDBOX, /allow-modals/);
  assert.doesNotMatch(WEB_SNIPPET_IFRAME_SANDBOX, /allow-top-navigation/);

  // Strict offline CSP blocks external network loads and form submissions
  assert.match(WEB_SNIPPET_INNER_CSP, /default-src 'none'/);
  assert.match(WEB_SNIPPET_INNER_CSP, /form-action 'none'/);
  assert.match(WEB_SNIPPET_INNER_CSP, /base-uri 'none'/);
  assert.doesNotMatch(WEB_SNIPPET_INNER_CSP, /https?:/);

  // Inner document injects CSP before storage shim and escapes </style> & </script>
  const inner = buildWebSnippetInnerHtml({
    html: '<div id="app">Hi</div>',
    css: "body { color: red; } </style><script>evil()</script>",
    js: 'const s = "</script><!--"; localStorage.setItem("k", "v");',
  });
  const cspIdx = inner.indexOf('http-equiv="Content-Security-Policy"');
  const shimIdx = inner.indexOf("localStorage");
  const htmlIdx = inner.indexOf('<div id="app">Hi</div>');
  assert.ok(cspIdx > 0 && shimIdx > cspIdx && htmlIdx > shimIdx);
  assert.doesNotMatch(inner, /<\/style><script>evil\(\)/i);
  assert.doesNotMatch(inner, /const s = "<\/script>/i);

  // Outer host document mounts iframe via DOM srcdoc assignment and prevents </script> breakout
  const host = buildWebSnippetHostHtml({
    html: '"><iframe src="https://evil.test"></iframe></script><script>alert(1)</script>',
    css: "",
    js: "",
  });
  assert.match(
    host,
    /<iframe id="edgo-snippet-frame" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"><\/iframe>/,
  );
  // Only our single harness <script> tag exists in the outer document
  assert.equal((host.match(/<script>/gi) ?? []).length, 1);
  assert.equal((host.match(/<\/script>/gi) ?? []).length, 1);
  assert.doesNotMatch(host, /evil\.test"><\/iframe>/);

  // Navigation allowlist permits only about:blank / about:srcdoc (+ hash fragments)
  assert.equal(isAllowedWebSnippetNavigationUrl("about:blank"), true);
  assert.equal(isAllowedWebSnippetNavigationUrl("about:srcdoc"), true);
  assert.equal(
    isAllowedWebSnippetNavigationUrl("about:srcdoc#section-1"),
    true,
  );
  assert.equal(isAllowedWebSnippetNavigationUrl("https://example.com"), false);
  assert.equal(
    isAllowedWebSnippetNavigationUrl("http://127.0.0.1:8080"),
    false,
  );
  assert.equal(isAllowedWebSnippetNavigationUrl("file:///etc/passwd"), false);
  assert.equal(isAllowedWebSnippetNavigationUrl("javascript:alert(1)"), false);
  assert.equal(isAllowedWebSnippetNavigationUrl("tel:123456"), false);
  assert.equal(isAllowedWebSnippetNavigationUrl("edgo://courses/1"), false);

  // Default tab resolution
  assert.equal(resolveWebSnippetDefaultTab(undefined), "preview");
  assert.equal(resolveWebSnippetDefaultTab("preview"), "preview");
  assert.equal(resolveWebSnippetDefaultTab("html"), "html");
  assert.equal(resolveWebSnippetDefaultTab("CSS"), "css");
  assert.equal(resolveWebSnippetDefaultTab("javascript"), "js");
  assert.equal(resolveWebSnippetDefaultTab("unknown"), "preview");

  // Console message parser validation & sanitization
  const { parseWebSnippetConsoleMessage, MAX_CONSOLE_LINE_LENGTH } =
    webSnippetSandbox;
  assert.deepEqual(
    {
      ...parseWebSnippetConsoleMessage(
        JSON.stringify({ type: "entry", level: "warn", text: "careful" }),
      ),
    },
    { type: "entry", level: "warn", text: "careful" },
  );
  assert.deepEqual(
    {
      ...parseWebSnippetConsoleMessage(
        JSON.stringify({ type: "entry", level: "weird", text: "fallback" }),
      ),
    },
    { type: "entry", level: "log", text: "fallback" },
  );
  assert.deepEqual(
    { ...parseWebSnippetConsoleMessage(JSON.stringify({ type: "clear" })) },
    { type: "clear" },
  );
  assert.equal(parseWebSnippetConsoleMessage("not-json"), null);
  assert.equal(parseWebSnippetConsoleMessage("[]"), null);
  assert.equal(
    parseWebSnippetConsoleMessage(
      JSON.stringify({ type: "entry", level: "log", text: 123 }),
    ),
    null,
  );
  assert.equal(parseWebSnippetConsoleMessage("a".repeat(5000)), null);
  const longParsed = parseWebSnippetConsoleMessage(
    JSON.stringify({
      type: "entry",
      level: "log",
      text: "z".repeat(MAX_CONSOLE_LINE_LENGTH + 50),
    }),
  );
  assert.equal(longParsed.text.length, MAX_CONSOLE_LINE_LENGTH + 1);
});

test("WebSnippetEditorBlock read-only mode auto-runs locked-down WebView, omits remove button, and shows selectable code tabs", () => {
  const { webSnippetEditorBlock } = loadWebSnippetModules();
  const WebSnippetEditorBlock = webSnippetEditorBlock.default;

  let renderer;
  act(() => {
    renderer = create(
      React.createElement(WebSnippetEditorBlock, {
        initialHtml: "<h1>Hello</h1>",
        initialCss: "h1 { color: purple; }",
        initialJs: 'localStorage.setItem("x", "1");',
        readOnly: true,
      }),
    );
  });

  const root = renderer.root;

  // No remove button in read-only mode
  assert.equal(
    root.findAll(
      (n) => n.props && n.props.accessibilityLabel === "Remove web snippet",
    ).length,
    0,
  );

  // Preview auto-runs immediately with locked-down WebView props
  const webView = root.findByType("WebView");
  assert.equal(webView.props.source.baseUrl, "about:blank");
  assert.deepEqual([...webView.props.originWhitelist], ["*"]);
  assert.equal(typeof webView.props.onMessage, "function");
  assert.equal(webView.props.incognito, true);
  assert.equal(webView.props.useSharedProcessPool, false);
  assert.equal(webView.props.sharedCookiesEnabled, false);
  assert.equal(webView.props.thirdPartyCookiesEnabled, false);
  assert.equal(webView.props.domStorageEnabled, false);
  assert.equal(webView.props.cacheEnabled, false);
  assert.equal(webView.props.mixedContentMode, "never");
  assert.equal(webView.props.allowFileAccess, false);
  assert.equal(webView.props.allowFileAccessFromFileURLs, false);
  assert.equal(webView.props.allowUniversalAccessFromFileURLs, false);
  assert.equal(webView.props.geolocationEnabled, false);
  assert.equal(webView.props.setSupportMultipleWindows, false);
  assert.equal(webView.props.javaScriptCanOpenWindowsAutomatically, false);
  assert.equal(webView.props.mediaCapturePermissionGrantType, "deny");
  assert.equal(
    webView.props.onShouldStartLoadWithRequest({ url: "about:srcdoc" }),
    true,
  );
  assert.equal(
    webView.props.onShouldStartLoadWithRequest({ url: "https://evil.test" }),
    false,
  );

  // Read-only card uses thread reader palette (gray-50 / dark:bg-gray-900), not editor neutral-950
  const allViewClasses = root
    .findAllByType("View")
    .map((v) => String(v.props.className ?? ""))
    .join(" ");
  assert.match(allViewClasses, /dark:bg-gray-900/);
  assert.doesNotMatch(allViewClasses, /dark:bg-neutral-950/);

  // Console output panel appears when snippet logs, styles errors in red, and clears cleanly
  assert.equal(
    root.findAll(
      (n) => n.props && n.props.accessibilityLabel === "Clear console output",
    ).length,
    0,
  );
  act(() => {
    webView.props.onMessage({
      nativeEvent: {
        data: JSON.stringify({
          type: "entry",
          level: "log",
          text: "Hello log",
        }),
      },
    });
    webView.props.onMessage({
      nativeEvent: {
        data: JSON.stringify({
          type: "entry",
          level: "error",
          text: "Boom error",
        }),
      },
    });
    // Malformed / oversized messages are ignored safely
    webView.props.onMessage({ nativeEvent: { data: "not-json" } });
    webView.props.onMessage({
      nativeEvent: { data: "x".repeat(5000) },
    });
  });
  const consoleTexts = root
    .findAllByType("Text")
    .map((t) =>
      Array.isArray(t.props.children)
        ? t.props.children.join("")
        : String(t.props.children ?? ""),
    );
  assert.ok(consoleTexts.includes("Console · 2"));
  assert.ok(consoleTexts.includes("Hello log"));
  assert.ok(consoleTexts.includes("Boom error"));
  const clearBtn = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Clear console output",
  );
  act(() => {
    clearBtn.props.onPress();
  });
  assert.equal(
    root.findAll(
      (n) => n.props && n.props.accessibilityLabel === "Clear console output",
    ).length,
    0,
  );

  // Process crash shows recovery UI and Reload restores WebView
  act(() => {
    webView.props.onRenderProcessGone();
  });
  assert.equal(root.findAllByType("WebView").length, 0);
  const reloadAfterCrash = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Reload stopped preview",
  );
  act(() => {
    reloadAfterCrash.props.onPress();
  });
  assert.equal(root.findAllByType("WebView").length, 1);

  // Switching to HTML tab in read-only mode renders selectable Text without TextInput
  const htmlTab = root.find(
    (n) => n.props && n.props.accessibilityLabel === "HTML section",
  );
  act(() => {
    htmlTab.props.onPress();
  });
  assert.equal(root.findAllByType("TextInput").length, 0);
  const textNodes = root.findAllByType("Text");
  assert.ok(textNodes.some((t) => t.props.children === "<h1>Hello</h1>"));
});

test("WebSnippetEditorBlock editor mode starts on HTML and live-previews edited files in the Preview tab", () => {
  const { webSnippetEditorBlock } = loadWebSnippetModules();
  const WebSnippetEditorBlock = webSnippetEditorBlock.default;

  const updates = [];
  let removed = false;

  let renderer;
  act(() => {
    renderer = create(
      React.createElement(WebSnippetEditorBlock, {
        initialHtml: "<p>Initial</p>",
        initialCss: "",
        initialJs: "",
        onChangeFiles: (files) => updates.push(files),
        onRemove: () => {
          removed = true;
        },
      }),
    );
  });

  const root = renderer.root;

  // Starts on HTML code input (no WebView mounted yet)
  assert.equal(root.findAllByType("WebView").length, 0);
  const input = root.findByType("TextInput");
  act(() => {
    input.props.onChangeText("<p>Updated Live</p>");
  });
  assert.equal(updates.at(-1).html, "<p>Updated Live</p>");

  // Switch to Preview tab -> renders WebView containing the updated HTML
  const previewTab = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Preview section",
  );
  act(() => {
    previewTab.props.onPress();
  });
  const webView = root.findByType("WebView");
  assert.match(webView.props.source.html, /Updated Live/);

  // Remove button works in editor mode
  const removeBtn = root.find(
    (n) => n.props && n.props.accessibilityLabel === "Remove web snippet",
  );
  act(() => {
    removeBtn.props.onPress();
  });
  assert.equal(removed, true);
});

test("MarkdownContent lifts <web-snippet> out of documents, figures, and paragraphs into read-only WebSnippetComponent previews", () => {
  const { markdownContent } = loadWebSnippetModules();
  const MarkdownContent = markdownContent.default;

  const doc = {
    type: "document",
    tag: "document",
    attrs: {},
    children: [
      {
        type: "element",
        tag: "paragraph",
        attrs: {},
        children: [{ type: "text", value: "Before snippet" }],
      },
      {
        type: "element",
        tag: "figure",
        attrs: {},
        children: [
          {
            type: "element",
            tag: "web-snippet",
            attrs: { layout: "compact", "default-tab": "preview" },
            children: [
              {
                type: "element",
                tag: "web-snippet-file",
                attrs: { language: "html" },
                children: [
                  { type: "text", value: "<button>Click me</button>" },
                ],
              },
              {
                type: "element",
                tag: "web-snippet-file",
                attrs: { language: "css" },
                children: [{ type: "text", value: "button { color: green; }" }],
              },
              {
                type: "element",
                tag: "web-snippet-file",
                attrs: { language: "js" },
                children: [
                  { type: "text", value: 'console.log("snippet ran");' },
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
        children: [{ type: "text", value: "After snippet" }],
      },
    ],
  };

  let renderer;
  act(() => {
    renderer = create(React.createElement(MarkdownContent, { node: doc }));
  });

  const root = renderer.root;
  const markdownSegments = root.findAllByType("EnrichedMarkdownText");
  assert.equal(markdownSegments.length, 2);
  assert.equal(markdownSegments[0].props.markdown, "Before snippet");
  assert.equal(markdownSegments[1].props.markdown, "After snippet");

  // Auto-run read-only WebView rendered with the extracted HTML, CSS, and JS
  const webViews = root.findAllByType("WebView");
  assert.equal(webViews.length, 1);
  assert.match(webViews[0].props.source.html, /Click me/);
  assert.match(webViews[0].props.source.html, /color: green/);
  assert.match(webViews[0].props.source.html, /snippet ran/);
});

test("WebSnippetEditorBlock aligns line-number gutter width across HTML, CSS, and JS tabs regardless of digit count", () => {
  const { webSnippetEditorBlock } = loadWebSnippetModules();
  const WebSnippetEditorBlock = webSnippetEditorBlock.default;

  const html10 = Array.from({ length: 10 }, (_, i) => `<p>${i + 1}</p>`).join(
    "\n",
  );
  const css100 = Array.from({ length: 100 }, (_, i) => `.c${i}{}`).join("\n");
  const js4 = Array.from({ length: 4 }, (_, i) => `const a${i} = ${i};`).join(
    "\n",
  );

  let renderer;
  act(() => {
    renderer = create(
      React.createElement(WebSnippetEditorBlock, {
        initialHtml: html10,
        initialCss: css100,
        initialJs: js4,
        readOnly: true,
        defaultTab: "html",
      }),
    );
  });

  const root = renderer.root;
  const getFirstLineGutter = () => {
    const gutterText = root.findAll(
      (n) =>
        n.type === "Text" &&
        Array.isArray(n.props.style) &&
        n.props.style.some((s) => s && s.textAlign === "right"),
    )[0];
    const widthStyle = gutterText.props.style.find(
      (s) => s && typeof s.minWidth === "number",
    );
    return { text: gutterText.props.children, minWidth: widthStyle.minWidth };
  };

  // HTML (10 lines) should use 3-digit width because CSS has 100 lines
  const htmlGutter = getFirstLineGutter();
  assert.equal(htmlGutter.text, "  1");
  assert.equal(htmlGutter.minWidth, 27);

  // Switch to CSS (100 lines)
  const cssTab = root.find(
    (n) => n.props && n.props.accessibilityLabel === "CSS section",
  );
  act(() => {
    cssTab.props.onPress();
  });
  const cssGutter = getFirstLineGutter();
  assert.equal(cssGutter.text, "  1");
  assert.equal(cssGutter.minWidth, 27);

  // Switch to JS (4 lines)
  const jsTab = root.find(
    (n) => n.props && n.props.accessibilityLabel === "JS section",
  );
  act(() => {
    jsTab.props.onPress();
  });
  const jsGutter = getFirstLineGutter();
  assert.equal(jsGutter.text, "  1");
  assert.equal(jsGutter.minWidth, 27);
});
