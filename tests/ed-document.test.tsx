import { render } from "@testing-library/react-native";
import MarkdownContent from "@/src/components/MarkdownContent";
import {
  edXmlToMarkdown,
  edXmlToPlaintext,
  hasMeaningfulContent,
  isValidEdXml,
  markdownToEdXml,
} from "@/src/lib/document/markdownToXml";
import { extractWebSnippetData } from "@/src/lib/document/xmlAst";
import { parseXml } from "@/src/lib/document/xmlParser";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("phosphor-react-native", () => {
  const React = require("react");
  const makeIcon = (name: string) => (props: Record<string, unknown>) =>
    React.createElement(name, props);
  return {
    CheckCircleIcon: makeIcon("CheckCircleIcon"),
    InfoIcon: makeIcon("InfoIcon"),
    WarningIcon: makeIcon("WarningIcon"),
    WarningOctagonIcon: makeIcon("WarningOctagonIcon"),
  };
});

jest.mock("react-native-enriched-markdown", () => {
  const React = require("react");
  return {
    EnrichedMarkdownText: (props: Record<string, unknown>) =>
      React.createElement("EnrichedMarkdownText", props),
  };
});

jest.mock("@/src/components/CodeBlock", () => "CodeBlock");
jest.mock("@/src/components/ContentImage", () => "ContentImage");
jest.mock("@/src/components/FileComponent", () => "FileComponent");
jest.mock("@/src/components/SpoilerText", () => {
  const React = require("react");
  return (props: Record<string, unknown>) =>
    React.createElement("SpoilerText", props);
});
jest.mock("@/src/components/VideoComponent", () => "VideoComponent");
jest.mock("@/src/components/WebSnippetComponent", () => "WebSnippetComponent");
jest.mock("@/src/providers/modalProvider", () => ({
  useLinkTextContext: () => ({ openLink: jest.fn(), showMenu: jest.fn() }),
}));

describe("edDocument", () => {
  test("markdownToEdXml converts paragraphs, inline marks, links, math, and escapes XML", () => {
    const md = [
      "Hello **bold**, *italic*, __underlined__, `a < b & c`, and [Ed](https://edstem.org?a=1&b=2).",
      "",
      "Equation: $x^2 + y^2$ and price $5 to $10.",
    ].join("\n");

    const xml = markdownToEdXml(md);
    expect(xml).toBe(
      '<document version="2.0">' +
        '<paragraph>Hello <bold>bold</bold>, <italic>italic</italic>, <underline>underlined</underline>, <code>a &lt; b &amp; c</code>, and <link href="https://edstem.org?a=1&amp;b=2">Ed</link>.</paragraph>' +
        "<paragraph>Equation: <math>x^2 + y^2</math> and price $5 to $10.</paragraph>" +
        "</document>",
    );
  });

  test("markdownToEdXml converts headings, lists, blockquotes, code blocks, callouts, and spoilers", () => {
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
    expect(xml).toMatch(/<heading level="1">Main Title<\/heading>/);
    expect(xml).toMatch(
      /<list style="bullet"><list-item><paragraph>First item<\/paragraph><\/list-item><list-item><paragraph>Second <bold>item<\/bold><\/paragraph><\/list-item><\/list>/,
    );
    expect(xml).toMatch(
      /<list style="number"><list-item><paragraph>Step one<\/paragraph><\/list-item><list-item><paragraph>Step two<\/paragraph><\/list-item><\/list>/,
    );
    expect(xml).toMatch(
      /<blockquote><paragraph>Quoted note<\/paragraph><\/blockquote>/,
    );
    expect(xml).toMatch(
      /<snippet language="python" runnable="false"><snippet-file id="code">print\(&apos;hi &lt;world&gt;&apos;\)<\/snippet-file><\/snippet>/,
    );
    expect(xml).toMatch(/<pre>plain pre<\/pre>/);
    expect(xml).toMatch(
      /<callout type="warning"><paragraph>Watch out!<\/paragraph><\/callout>/,
    );
    expect(xml).toMatch(
      /<spoiler><paragraph>Secret answer<\/paragraph><\/spoiler>/,
    );
  });

  test("edXmlToMarkdown preserves existing media elements across edit round-trip", () => {
    const originalXml =
      '<document version="2.0">' +
      "<paragraph>See screenshot below:</paragraph>" +
      '<figure><image src="https://static.us.edusercontent.com/files/abc" width="800" height="600"/></figure>' +
      '<file url="https://static.us.edusercontent.com/files/doc.pdf" filename="doc.pdf"/>' +
      "<paragraph>Thanks!</paragraph>" +
      "</document>";

    const md = edXmlToMarkdown(originalXml);
    expect(md).toMatch(/See screenshot below:/);
    expect(md).toMatch(
      /<figure><image src="https:\/\/static\.us\.edusercontent\.com\/files\/abc" width="800" height="600"\/><\/figure>/,
    );
    expect(md).toMatch(
      /<file url="https:\/\/static\.us\.edusercontent\.com\/files\/doc\.pdf" filename="doc\.pdf"\/>/,
    );

    // User edits typo and saves
    const editedMd = md.replace("Thanks!", "Thank you!");
    const roundTripped = markdownToEdXml(editedMd);

    expect(roundTripped).toMatch(/<paragraph>Thank you!<\/paragraph>/);
    expect(roundTripped).toMatch(
      /<figure><image src="https:\/\/static\.us\.edusercontent\.com\/files\/abc" width="800" height="600"\/><\/figure>/,
    );
    expect(roundTripped).toMatch(
      /<file url="https:\/\/static\.us\.edusercontent\.com\/files\/doc\.pdf" filename="doc\.pdf"\/>/,
    );
  });

  test("edXmlToMarkdown handles headings with both level and number attributes, snippets, and callouts", () => {
    const xml =
      '<document version="2.0">' +
      '<heading number="2">Section</heading>' +
      "<paragraph>Use <code>foo()</code> for <bold>fast</bold> results.</paragraph>" +
      '<snippet language="ts" runnable="false"><snippet-file>const x = 1;</snippet-file></snippet>' +
      '<callout type="info"><paragraph>Heads up</paragraph></callout>' +
      "</document>";

    const md = edXmlToMarkdown(xml);
    expect(md).toBe(
      [
        "## Section",
        "Use `foo()` for **fast** results.",
        "```ts\nconst x = 1;\n```",
        "> [!NOTE]\n> Heads up",
      ].join("\n\n"),
    );
  });

  test("markdownToEdXml supports enriched markdown underline (_text_), admonitions, spoilers (||text||), and preserves snake_case", () => {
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
    expect(xml).toMatch(/<underline>underlined text<\/underline>/);
    expect(xml).toMatch(/my_var_name/);
    expect(xml).not.toMatch(/<underline>var<\/underline>/);
    expect(xml).toMatch(
      /<callout type="warning"><paragraph>Watch closely!<\/paragraph><\/callout>/,
    );
    expect(xml).toMatch(
      /<spoiler><paragraph>Whole line spoiler<\/paragraph><\/spoiler>/,
    );
    expect(xml).toMatch(/<math>a\^2 \+ b\^2 = c\^2<\/math>/);

    const backToMd = edXmlToMarkdown(xml);
    expect(backToMd).toMatch(/_underlined text_/);
    expect(backToMd).toMatch(/> \[!WARNING\]\n> Watch closely!/);
    expect(backToMd).toMatch(/\|\|Whole line spoiler\|\|/);
  });

  test("parseXml output renders cleanly with MarkdownContent via EnrichedMarkdownText", async () => {
    const xml = markdownToEdXml(
      "## Preview Title\n\nCheck **this** and `inline()`.\n\n> [!NOTE]\n> Callout text",
    );
    const ast = parseXml(xml);
    expect(ast).not.toBeNull();
    expect(ast?.tag).toBe("document");
    if (!ast) return;

    const screen = await render(
      <MarkdownContent node={ast} context={{ courseId: 42 }} />,
    );
    const tree = screen.toJSON() as {
      type: string;
      children: Array<{
        type: string;
        props: Record<string, unknown>;
        children: Array<{
          children: Array<{ type: string; props: Record<string, unknown> }>;
        }>;
      }>;
    };
    expect(tree.type).toBe("View");
    expect(tree.children).toHaveLength(2);
    expect(tree.children[0].type).toBe("EnrichedMarkdownText");
    expect(String(tree.children[0].props.markdown)).toMatch(/## Preview Title/);
    expect(String(tree.children[0].props.markdown)).toMatch(
      /Check \*\*this\*\* and `inline\(\)`\./,
    );
    // Second child is the native EdGo callout card wrapping EnrichedMarkdownText
    expect(tree.children[1].type).toBe("View");
    expect(tree.children[1].children[0].children[0].type).toBe("InfoIcon");
    expect(tree.children[1].children[1].children[0].props.markdown).toBe(
      "Callout text",
    );
  });

  test("edXmlToPlaintext, isValidEdXml, and hasMeaningfulContent handle edge cases", () => {
    expect(
      edXmlToPlaintext(
        '<document version="2.0"><paragraph>Hello &amp; <bold>world</bold></paragraph></document>',
      ),
    ).toBe("Hello & world");

    expect(
      isValidEdXml(
        '<document version="2.0"><paragraph>ok</paragraph></document>',
      ),
    ).toBe(true);
    expect(isValidEdXml("<paragraph>missing root</paragraph>")).toBe(false);
    expect(isValidEdXml("plain text")).toBe(false);

    expect(hasMeaningfulContent("   ", "markdown")).toBe(false);
    expect(hasMeaningfulContent("hi", "markdown")).toBe(true);
    expect(
      hasMeaningfulContent(
        '<document version="2.0"><paragraph></paragraph></document>',
        "xml",
      ),
    ).toBe(false);
    expect(
      hasMeaningfulContent(
        '<document version="2.0"><figure><image src="https://example.com/a.png"/></figure></document>',
        "xml",
      ),
    ).toBe(true);
  });

  test("edXmlToMarkdown and markdownToEdXml round-trip runnable/line-numbers snippets and multi-line web snippets", () => {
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
    expect(md).toMatch(
      /```py~rl\ndef test\(\):\n {4}print\("test"\)\ntest\(\)\n```/,
    );
    expect(md).toMatch(/<web-snippet layout="compact" default-tab="preview">/);

    const roundTripped = markdownToEdXml(md);
    expect(roundTripped).toMatch(
      /<snippet language="py" runnable="true" line-numbers="true"><snippet-file id="code">def test\(\):/,
    );

    const ast = parseXml(roundTripped);
    const wsNode = ast?.children?.find(
      (c) => c.type === "element" && c.tag === "web-snippet",
    );
    expect(wsNode).toBeDefined();
    if (!wsNode || wsNode.type === "text") return;
    const data = extractWebSnippetData(wsNode);
    expect(data.html).toBe('<h1 id="message">Hi</h1>\n<p>Body</p>');
    expect(data.css).toBe("body {\n  margin: 0;\n}");
    expect(data.js).toBe('console.log("THIS RAN");');
    expect(data.attrs).toEqual({
      layout: "compact",
      "default-tab": "preview",
    });
  });

  test("edXmlToMarkdown produces valid CommonMark for adjacent/trailing-space emphasis and spoiler lists, and markdownToEdXml parses ***bold+italic***", () => {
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
    expect(md).not.toMatch(/\*\*\*/);
    expect(md).toMatch(/\*\*a\*\* \*b\* _c_/);
    expect(md).toMatch(/- \|\|1\|\|/);
    expect(md).toMatch(/1\. \|\|2\|\|/);
    expect(md).toMatch(/NonSpoilerTextTest \*\*a \*b\* _c_\*\*/);

    // Triple-asterisk bold+italic round-trips cleanly
    const roundTripped = markdownToEdXml("Mix ***both*** and **a *b* _c_**");
    expect(roundTripped).toMatch(/<bold><italic>both<\/italic><\/bold>/);
    expect(roundTripped).toMatch(
      /<bold>a <italic>b<\/italic> <underline>c<\/underline><\/bold>/,
    );
  });

  test("edXmlToMarkdown and markdownToEdXml round-trip a single spoiler block containing paragraphs, lists, and headings", () => {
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

    expect(roundTripped).toBe(originalXml);

    // Partial spoiler inside a normal list item stays inline rather than wrapping the whole list
    const mixedListXml = markdownToEdXml("- Normal item\n- ||Hidden item||");
    expect(mixedListXml).toBe(
      '<document version="2.0"><list style="bullet"><list-item><paragraph>Normal item</paragraph></list-item><list-item><paragraph><spoiler>Hidden item</spoiler></paragraph></list-item></list></document>',
    );
  });
});
