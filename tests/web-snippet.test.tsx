import { act, fireEvent, render } from "@testing-library/react-native";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("phosphor-react-native", () => {
  const React = require("react");
  return new Proxy(
    {},
    {
      get(_target, prop) {
        return (props: Record<string, unknown>) =>
          React.createElement(String(prop), props);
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

jest.mock("@/src/lib/codeRunner", () => ({
  decodeFontStyle: () => ({}),
}));

jest.mock("@/src/providers/highlightProvider", () => ({
  useOptionalHighlighter: () => null,
}));

jest.mock("@/src/components/CodeBlock", () => "CodeBlock");
jest.mock("@/src/components/ContentImage", () => "ContentImage");
jest.mock("@/src/components/FileComponent", () => "FileComponent");
jest.mock("@/src/components/SpoilerText", () => "SpoilerText");
jest.mock("@/src/components/VideoComponent", () => "VideoComponent");
jest.mock("@/src/providers/modalProvider", () => ({
  useLinkTextContext: () => ({ openLink: jest.fn(), showMenu: jest.fn() }),
}));

import MarkdownContent from "@/src/components/MarkdownContent";
import WebSnippetEditorBlock from "@/src/components/WebSnippetEditorBlock";
import type { XmlElementNode } from "@/src/lib/document/xmlAst";
import {
  buildWebSnippetHostHtml,
  buildWebSnippetInnerHtml,
  isAllowedWebSnippetNavigationUrl,
  MAX_CONSOLE_LINE_LENGTH,
  parseWebSnippetConsoleMessage,
  resolveWebSnippetDefaultTab,
  WEB_SNIPPET_IFRAME_SANDBOX,
  WEB_SNIPPET_INNER_CSP,
} from "@/src/lib/webSnippetSandbox";

describe("webSnippetSandbox & WebSnippetEditorBlock", () => {
  test("enforces strict iframe sandbox, offline CSP, storage shim, and breakout-safe serialization", () => {
    expect(WEB_SNIPPET_IFRAME_SANDBOX).toBe("allow-scripts allow-forms");
    expect(WEB_SNIPPET_IFRAME_SANDBOX).not.toMatch(/allow-same-origin/);
    expect(WEB_SNIPPET_IFRAME_SANDBOX).not.toMatch(/allow-popups/);
    expect(WEB_SNIPPET_IFRAME_SANDBOX).not.toMatch(/allow-modals/);
    expect(WEB_SNIPPET_IFRAME_SANDBOX).not.toMatch(/allow-top-navigation/);

    expect(WEB_SNIPPET_INNER_CSP).toMatch(/default-src 'none'/);
    expect(WEB_SNIPPET_INNER_CSP).toMatch(/form-action 'none'/);
    expect(WEB_SNIPPET_INNER_CSP).toMatch(/base-uri 'none'/);
    expect(WEB_SNIPPET_INNER_CSP).not.toMatch(/https?:/);

    const inner = buildWebSnippetInnerHtml({
      html: '<div id="app">Hi</div>',
      css: "body { color: red; } </style><script>evil()</script>",
      js: 'const s = "</script><!--"; localStorage.setItem("k", "v");',
    });
    const cspIdx = inner.indexOf('http-equiv="Content-Security-Policy"');
    const shimIdx = inner.indexOf("localStorage");
    const htmlIdx = inner.indexOf('<div id="app">Hi</div>');
    expect(cspIdx).toBeGreaterThan(0);
    expect(shimIdx).toBeGreaterThan(cspIdx);
    expect(htmlIdx).toBeGreaterThan(shimIdx);
    expect(inner).not.toMatch(/<\/style><script>evil\(\)/i);
    expect(inner).not.toMatch(/const s = "<\/script>/i);

    const host = buildWebSnippetHostHtml({
      html: '"><iframe src="https://evil.test"></iframe></script><script>alert(1)</script>',
      css: "",
      js: "",
    });
    expect(host).toMatch(
      /<iframe id="edgo-snippet-frame" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"><\/iframe>/,
    );
    expect((host.match(/<script>/gi) ?? []).length).toBe(1);
    expect((host.match(/<\/script>/gi) ?? []).length).toBe(1);
    expect(host).not.toMatch(/evil\.test"><\/iframe>/);

    expect(isAllowedWebSnippetNavigationUrl("about:blank")).toBe(true);
    expect(isAllowedWebSnippetNavigationUrl("about:srcdoc")).toBe(true);
    expect(isAllowedWebSnippetNavigationUrl("about:srcdoc#section-1")).toBe(
      true,
    );
    expect(isAllowedWebSnippetNavigationUrl("https://example.com")).toBe(false);
    expect(isAllowedWebSnippetNavigationUrl("http://127.0.0.1:8080")).toBe(
      false,
    );
    expect(isAllowedWebSnippetNavigationUrl("file:///etc/passwd")).toBe(false);
    expect(isAllowedWebSnippetNavigationUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedWebSnippetNavigationUrl("tel:123456")).toBe(false);
    expect(isAllowedWebSnippetNavigationUrl("edgo://courses/1")).toBe(false);

    expect(resolveWebSnippetDefaultTab(undefined)).toBe("preview");
    expect(resolveWebSnippetDefaultTab("preview")).toBe("preview");
    expect(resolveWebSnippetDefaultTab("html")).toBe("html");
    expect(resolveWebSnippetDefaultTab("CSS")).toBe("css");
    expect(resolveWebSnippetDefaultTab("javascript")).toBe("js");
    expect(resolveWebSnippetDefaultTab("unknown")).toBe("preview");

    expect(
      parseWebSnippetConsoleMessage(
        JSON.stringify({ type: "entry", level: "warn", text: "careful" }),
      ),
    ).toEqual({ type: "entry", level: "warn", text: "careful" });
    expect(
      parseWebSnippetConsoleMessage(
        JSON.stringify({ type: "entry", level: "weird", text: "fallback" }),
      ),
    ).toEqual({ type: "entry", level: "log", text: "fallback" });
    expect(
      parseWebSnippetConsoleMessage(JSON.stringify({ type: "clear" })),
    ).toEqual({ type: "clear" });
    expect(parseWebSnippetConsoleMessage("not-json")).toBeNull();
    expect(parseWebSnippetConsoleMessage("[]")).toBeNull();
    expect(
      parseWebSnippetConsoleMessage(
        JSON.stringify({ type: "entry", level: "log", text: 123 }),
      ),
    ).toBeNull();
    expect(parseWebSnippetConsoleMessage("a".repeat(5000))).toBeNull();

    const longParsed = parseWebSnippetConsoleMessage(
      JSON.stringify({
        type: "entry",
        level: "log",
        text: "z".repeat(MAX_CONSOLE_LINE_LENGTH + 50),
      }),
    );
    expect(longParsed && longParsed.type === "entry").toBe(true);
    if (longParsed && longParsed.type === "entry") {
      expect(longParsed.text.length).toBe(MAX_CONSOLE_LINE_LENGTH + 1);
    }
  });

  test("WebSnippetEditorBlock read-only mode auto-runs locked-down WebView, omits remove button, and shows selectable code tabs", async () => {
    const screen = await render(
      <WebSnippetEditorBlock
        initialHtml="<h1>Hello</h1>"
        initialCss="h1 { color: purple; }"
        initialJs='localStorage.setItem("x", "1");'
        readOnly
      />,
    );
    const root = screen.root;
    if (!root) throw new Error("Expected root");

    // No remove button in read-only mode
    expect(screen.queryByLabelText("Remove web snippet")).toBeNull();

    // Preview auto-runs immediately with locked-down WebView props
    const webViews = root.queryAll((n) => n.type === "WebView");
    expect(webViews).toHaveLength(1);
    const webView = webViews[0];
    expect(webView.props.source.baseUrl).toBe("about:blank");
    expect([...webView.props.originWhitelist]).toEqual(["*"]);
    expect(typeof webView.props.onMessage).toBe("function");
    expect(webView.props.incognito).toBe(true);
    expect(webView.props.useSharedProcessPool).toBe(false);
    expect(webView.props.sharedCookiesEnabled).toBe(false);
    expect(webView.props.thirdPartyCookiesEnabled).toBe(false);
    expect(webView.props.domStorageEnabled).toBe(false);
    expect(webView.props.cacheEnabled).toBe(false);
    expect(webView.props.mixedContentMode).toBe("never");
    expect(webView.props.allowFileAccess).toBe(false);
    expect(webView.props.allowFileAccessFromFileURLs).toBe(false);
    expect(webView.props.allowUniversalAccessFromFileURLs).toBe(false);
    expect(webView.props.geolocationEnabled).toBe(false);
    expect(webView.props.setSupportMultipleWindows).toBe(false);
    expect(webView.props.javaScriptCanOpenWindowsAutomatically).toBe(false);
    expect(webView.props.mediaCapturePermissionGrantType).toBe("deny");
    expect(
      webView.props.onShouldStartLoadWithRequest({ url: "about:srcdoc" }),
    ).toBe(true);
    expect(
      webView.props.onShouldStartLoadWithRequest({ url: "https://evil.test" }),
    ).toBe(false);

    // Read-only card uses thread reader palette (gray-50 / dark:bg-gray-900)
    const allViewClasses = root
      .queryAll((n) => n.type === "View", { includeSelf: true })
      .map((v) => String(v.props.className ?? ""))
      .join(" ");
    expect(allViewClasses).toMatch(/dark:bg-gray-900/);
    expect(allViewClasses).not.toMatch(/dark:bg-neutral-950/);

    // Console output panel appears when snippet logs, styles errors in red, and clears cleanly
    expect(screen.queryByLabelText("Clear console output")).toBeNull();
    await act(async () => {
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
      webView.props.onMessage({ nativeEvent: { data: "not-json" } });
      webView.props.onMessage({ nativeEvent: { data: "x".repeat(5000) } });
    });

    expect(screen.getByText("Console · 2")).toBeTruthy();
    expect(screen.getByText("Hello log")).toBeTruthy();
    expect(screen.getByText("Boom error")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Clear console output"));
    expect(screen.queryByLabelText("Clear console output")).toBeNull();

    // Process crash shows recovery UI and Reload restores WebView
    await act(async () => {
      webView.props.onRenderProcessGone();
    });
    expect(root.queryAll((n) => n.type === "WebView")).toHaveLength(0);
    await fireEvent.press(screen.getByLabelText("Reload stopped preview"));
    expect(root.queryAll((n) => n.type === "WebView")).toHaveLength(1);

    // Switching to HTML tab in read-only mode renders selectable Text without TextInput
    await fireEvent.press(screen.getByLabelText("HTML section"));
    expect(root.queryAll((n) => n.type === "TextInput")).toHaveLength(0);
    expect(screen.getByText("<h1>Hello</h1>")).toBeTruthy();
  });

  test("WebSnippetEditorBlock editor mode starts on HTML and live-previews edited files in the Preview tab", async () => {
    const updates: Array<{ html: string; css: string; js: string }> = [];
    let removed = false;

    const screen = await render(
      <WebSnippetEditorBlock
        initialHtml="<p>Initial</p>"
        initialCss=""
        initialJs=""
        onChangeFiles={(files) => updates.push(files)}
        onRemove={() => {
          removed = true;
        }}
      />,
    );
    const root = screen.root;
    if (!root) throw new Error("Expected root");

    // Starts on HTML code input (no WebView mounted yet)
    expect(root.queryAll((n) => n.type === "WebView")).toHaveLength(0);
    const inputs = root.queryAll((n) => n.type === "TextInput");
    expect(inputs).toHaveLength(1);
    await fireEvent.changeText(inputs[0], "<p>Updated Live</p>");
    expect(updates.at(-1)?.html).toBe("<p>Updated Live</p>");

    // Switch to Preview tab -> renders WebView containing the updated HTML
    await fireEvent.press(screen.getByLabelText("Preview section"));
    const webViews = root.queryAll((n) => n.type === "WebView");
    expect(webViews).toHaveLength(1);
    expect(String(webViews[0].props.source.html)).toMatch(/Updated Live/);

    // Remove button works in editor mode
    await fireEvent.press(screen.getByLabelText("Remove web snippet"));
    expect(removed).toBe(true);
  });

  test("MarkdownContent lifts <web-snippet> out of documents, figures, and paragraphs into read-only WebSnippetComponent previews", async () => {
    const doc: XmlElementNode = {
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
                  children: [
                    { type: "text", value: "button { color: green; }" },
                  ],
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

    const screen = await render(<MarkdownContent node={doc} />);
    const root = screen.root;
    if (!root) throw new Error("Expected root");

    const markdownSegments = root.queryAll(
      (n) => n.type === "EnrichedMarkdownText",
    );
    expect(markdownSegments).toHaveLength(2);
    expect(markdownSegments[0].props.markdown).toBe("Before snippet");
    expect(markdownSegments[1].props.markdown).toBe("After snippet");

    // Auto-run read-only WebView rendered with the extracted HTML, CSS, and JS
    const webViews = root.queryAll((n) => n.type === "WebView");
    expect(webViews).toHaveLength(1);
    expect(String(webViews[0].props.source.html)).toMatch(/Click me/);
    expect(String(webViews[0].props.source.html)).toMatch(/color: green/);
    expect(String(webViews[0].props.source.html)).toMatch(/snippet ran/);
  });

  test("WebSnippetEditorBlock aligns line-number gutter width across HTML, CSS, and JS tabs regardless of digit count", async () => {
    const html10 = Array.from({ length: 10 }, (_, i) => `<p>${i + 1}</p>`).join(
      "\n",
    );
    const css100 = Array.from({ length: 100 }, (_, i) => `.c${i}{}`).join("\n");
    const js4 = Array.from({ length: 4 }, (_, i) => `const a${i} = ${i};`).join(
      "\n",
    );

    const screen = await render(
      <WebSnippetEditorBlock
        initialHtml={html10}
        initialCss={css100}
        initialJs={js4}
        readOnly
        defaultTab="html"
      />,
    );
    const root = screen.root;
    if (!root) throw new Error("Expected root");

    const getFirstLineGutter = () => {
      const gutterText = root.queryAll(
        (n) =>
          n.type === "Text" &&
          Array.isArray(n.props.style) &&
          n.props.style.some(
            (s: { textAlign?: string } | null) => s && s.textAlign === "right",
          ),
      )[0];
      const widthStyle = (
        gutterText.props.style as Array<{ minWidth?: number } | null>
      ).find((s) => s && typeof s.minWidth === "number");
      return {
        text: gutterText.props.children,
        minWidth: widthStyle?.minWidth,
      };
    };

    // HTML (10 lines) should use 3-digit width because CSS has 100 lines
    expect(getFirstLineGutter()).toEqual({ text: "  1", minWidth: 27 });

    await fireEvent.press(screen.getByLabelText("CSS section"));
    expect(getFirstLineGutter()).toEqual({ text: "  1", minWidth: 27 });

    await fireEvent.press(screen.getByLabelText("JS section"));
    expect(getFirstLineGutter()).toEqual({ text: "  1", minWidth: 27 });
  });
});
