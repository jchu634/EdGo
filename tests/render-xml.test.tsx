import { render } from "@testing-library/react-native";
import { useUniwind } from "uniwind";

const mockPushedRoutes: string[] = [];
const mockOpenedLinks: string[] = [];
const mockShownMenus: string[] = [];

jest.mock("expo-router", () => ({
  useRouter: () => ({
    push: (route: string) => mockPushedRoutes.push(route),
  }),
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
  useLinkTextContext: () => ({
    openLink: (url: string) => mockOpenedLinks.push(url),
    showMenu: (url: string) => mockShownMenus.push(url),
  }),
}));

import MarkdownContent, {
  READER_BLOCK_RENDERERS,
} from "@/src/components/MarkdownContent";
import { needsGfmFlavor } from "@/src/lib/document/readerChunks";
import type { XmlElementNode } from "@/src/lib/document/xmlAst";
import {
  edXmlNodeToReaderMarkdown,
  splitEmails,
  splitLinks,
} from "@/src/lib/document/xmlToMarkdown";
import { getReaderMarkdownStyle } from "@/src/lib/markdownTheme";

interface JsonNode {
  type: string;
  props: Record<string, unknown>;
  children: JsonNode[];
}

describe("renderXML & readerMarkdown", () => {
  beforeEach(() => {
    mockPushedRoutes.length = 0;
    mockOpenedLinks.length = 0;
    mockShownMenus.length = 0;
    (useUniwind as jest.Mock).mockReturnValue({ theme: "light" });
  });

  test("renders blockquote with paragraph children in curved flatline card", async () => {
    const doc: XmlElementNode = {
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

    const screen = await render(<MarkdownContent node={doc} />);
    const tree = screen.toJSON() as unknown as JsonNode;
    const quoteCard = tree.children[0];
    expect(quoteCard.type).toBe("View");
    expect(String(quoteCard.props.className)).toMatch(/ml-4/);
    expect(String(quoteCard.props.className)).toMatch(
      /rounded-l-sm rounded-r-2xl/,
    );
    expect(String(quoteCard.children[0].props.className)).toContain("w-1");
    const mdNode = quoteCard.children[1].children[0];
    expect(mdNode.type).toBe("EnrichedMarkdownText");
    expect(mdNode.props.markdown).toBe("Quoted **text**");
    expect(mdNode.props.flavor).toBe("commonmark");
  });

  test("renders blockquote with direct inline children", async () => {
    const node: XmlElementNode = {
      type: "element",
      tag: "blockquote",
      attrs: {},
      children: [{ type: "text", value: "Direct quote" }],
    };

    const screen = await render(<MarkdownContent node={node} />);
    const tree = screen.toJSON() as unknown as JsonNode;
    const quoteCard = tree.children[0];
    const mdNode = quoteCard.children[1].children[0];
    expect(mdNode.type).toBe("EnrichedMarkdownText");
    expect(mdNode.props.markdown).toBe("Direct quote");
  });

  test("renders callouts with native EdGo card styling, caution octagon icon, and tinted text", async () => {
    (useUniwind as jest.Mock).mockReturnValue({ theme: "dark" });
    const cases: Array<[string | undefined, string, string, string]> = [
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
      const node: XmlElementNode = {
        type: "element",
        tag: "callout",
        attrs: type ? { type } : {},
        children: [{ type: "text", value: "Callout message" }],
      };

      const screen = await render(<MarkdownContent node={node} />);
      const tree = screen.toJSON() as unknown as JsonNode;
      const calloutView = tree.children[0];
      expect(calloutView.type).toBe("View");
      const edgeView = calloutView.children[0];
      expect(String(edgeView.props.className)).toMatch(
        new RegExp(expectedEdge),
      );
      expect(edgeView.children[0].type).toBe(expectedIcon);

      const bodyView = calloutView.children[1];
      const mdNode = bodyView.children[0];
      expect(mdNode.type).toBe("EnrichedMarkdownText");
      expect(mdNode.props.markdown).toBe("Callout message");
      expect(
        (mdNode.props.markdownStyle as { paragraph: { color: string } })
          .paragraph.color,
      ).toBe(expectedTextColor);
      await screen.unmount();
    }
  });

  test("omits bare marker on list-item that only wraps a nested list", () => {
    const listNode: XmlElementNode = {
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

    expect(edXmlNodeToReaderMarkdown(listNode)).toBe(
      "  - Nested item\n- Top-level item",
    );
  });

  test("auto-links plaintext emails in paragraphs without breaking explicit mailto links", () => {
    expect(
      splitEmails(
        "email Alice (alice.smith@example.edu) and Bob (bob.jones@example.edu) immediately.",
      ),
    ).toEqual([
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
    ]);

    expect(splitEmails("Contact user@example.com.au.")).toEqual([
      { kind: "text", text: "Contact " },
      {
        kind: "email",
        text: "user@example.com.au",
        email: "user@example.com.au",
      },
      { kind: "text", text: "." },
    ]);

    const doc: XmlElementNode = {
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
              value: "email Alice (alice.smith@example.edu) and",
            },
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

    expect(edXmlNodeToReaderMarkdown(doc)).toBe(
      "email Alice ([alice.smith@example.edu](mailto:alice.smith@example.edu)) and [bob.jones@example.edu](mailto:bob.jones@example.edu).",
    );
  });

  test("renders underline and bold together in paragraphs and list-items", () => {
    const doc: XmlElementNode = {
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

    expect(edXmlNodeToReaderMarkdown(doc)).toBe(
      "The workshop starts _**next Monday**_ - bring a laptop\n\n- Participants _**should**_ register in advance.",
    );
  });

  test("avoids spurious spaces before closing punctuation and after opening punctuation", () => {
    const doc: XmlElementNode = {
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

    expect(edXmlNodeToReaderMarkdown(doc)).toBe(
      'When you spot a **minor typo**, open the [feedback page](https://example.com/form) before **noon on Tuesday**. Updates post daily.\n\nLabel it "*draft*" (see: **help desk** at [help@example.edu](mailto:help@example.edu)).',
    );
  });

  test("does not partially auto-link emails preceded by non-delimiter characters", () => {
    expect(
      splitEmails("Contact o'brien@example.edu or ssh://git@github.com"),
    ).toEqual([
      {
        kind: "text",
        text: "Contact o'brien@example.edu or ssh://git@github.com",
      },
    ]);
    expect(splitEmails("Email (alice@example.edu) or bob@example.edu")).toEqual(
      [
        { kind: "text", text: "Email (" },
        {
          kind: "email",
          text: "alice@example.edu",
          email: "alice@example.edu",
        },
        { kind: "text", text: ") or " },
        { kind: "email", text: "bob@example.edu", email: "bob@example.edu" },
      ],
    );
  });

  test("auto-links plaintext http and https URLs and #thread refs without breaking explicit links", async () => {
    expect(
      splitLinks(
        "Visit https://example.com/docs and (http://localhost:3000/test), or see https://en.wikipedia.org/wiki/Foo_(bar)!",
      ),
    ).toEqual([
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
    ]);

    const doc: XmlElementNode = {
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

    const screen = await render(
      <MarkdownContent
        node={doc}
        context={{
          courseId: 7,
          maxThreadNumber: 100,
        }}
      />,
    );
    const tree = screen.toJSON() as unknown as JsonNode;
    expect(tree.props.markdown).toBe(
      "See [#42](edgo-thread://7/42) and [https://example.com/path/@user#12](https://example.com/path/@user#12) and [explicit link](https://explicit.example.com).",
    );

    (tree.props.onLinkPress as (e: { url: string }) => void)({
      url: "edgo-thread://7/42",
    });
    (tree.props.onLinkPress as (e: { url: string }) => void)({
      url: "https://explicit.example.com",
    });
    (tree.props.onLinkLongPress as (e: { url: string }) => void)({
      url: "edgo-thread://7/42",
    });
    (tree.props.onLinkLongPress as (e: { url: string }) => void)({
      url: "https://explicit.example.com",
    });

    expect(mockPushedRoutes).toEqual(["/courses/7/42"]);
    expect(mockOpenedLinks).toEqual(["https://explicit.example.com"]);
    expect(mockShownMenus).toEqual(["https://explicit.example.com"]);
  });

  test("handles link autodetection edge cases: host validation, quotes, CJK, zero-width chars, and comma-separated URLs", () => {
    expect(
      splitLinks(
        "Bad: https://?q https:///path/x https://:8080/x https://.a/x https://user@/x",
      ),
    ).toEqual([
      {
        kind: "text",
        text: "Bad: https://?q https:///path/x https://:8080/x https://.a/x https://user@/x",
      },
    ]);

    expect(
      splitLinks("见https://example.com。和「https://example.org/x」…"),
    ).toEqual([
      { kind: "text", text: "见" },
      { kind: "link", text: "https://example.com", url: "https://example.com" },
      { kind: "text", text: "。和「" },
      {
        kind: "link",
        text: "https://example.org/x",
        url: "https://example.org/x",
      },
      { kind: "text", text: "」…" },
    ]);

    expect(splitLinks("Link: https://example.com\u200Bnext")).toEqual([
      { kind: "text", text: "Link: " },
      { kind: "link", text: "https://example.com", url: "https://example.com" },
      { kind: "text", text: "\u200Bnext" },
    ]);

    expect(
      splitLinks(
        "https://a.com,https://b.com and https://maps.example.com/@37.7,-122.4",
      ),
    ).toEqual([
      { kind: "link", text: "https://a.com", url: "https://a.com" },
      { kind: "text", text: "," },
      { kind: "link", text: "https://b.com", url: "https://b.com" },
      { kind: "text", text: " and " },
      {
        kind: "link",
        text: "https://maps.example.com/@37.7,-122.4",
        url: "https://maps.example.com/@37.7,-122.4",
      },
    ]);
  });

  test("READER_BLOCK_RENDERERS renders code and images while MarkdownContent lifts file and video into native AST chunks", async () => {
    const snippetNode: XmlElementNode = {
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
    expect(md).toBe("```py~rl\nprint(1 + 2)\n```");
    expect(needsGfmFlavor(snippetNode)).toBe(true);

    const codeEl = READER_BLOCK_RENDERERS.code?.({
      id: "b1",
      kind: "code",
      placement: "root",
      language: "py~rl",
      code: "print(1 + 2)",
      isComplete: true,
    }) as { type: string; props: Record<string, unknown> };
    expect(codeEl.type).toBe("CodeBlock");
    expect(codeEl.props.lang).toBe("py");
    expect(codeEl.props.runnable).toBe(true);
    expect(codeEl.props.lineNumbers).toBe(true);

    const imgEl = READER_BLOCK_RENDERERS.image?.({
      id: "b2",
      kind: "image",
      placement: "root",
      url: "https://static.edusercontent.com/a.png",
      altText: "",
      title: "ed-img:800x400",
      occurrenceId: "o1",
    }) as { type: string; props: Record<string, unknown> };
    expect(imgEl.type).toBe("ContentImage");
    expect(imgEl.props.aspectRatio).toBe(2);

    // No link renderer title smuggling ("ed-file" / "ed-video")
    expect(READER_BLOCK_RENDERERS.link).toBeUndefined();

    // <file> and <video> render directly as native chunks from AST
    const mediaDoc: XmlElementNode = {
      type: "document",
      tag: "document",
      attrs: {},
      children: [
        {
          type: "element",
          tag: "file",
          attrs: {
            url: "https://static.edusercontent.com/hw.pdf",
            filename: "hw.pdf",
          },
          children: [],
          selfClosing: true,
        },
        {
          type: "element",
          tag: "figure",
          attrs: {},
          children: [
            {
              type: "element",
              tag: "video",
              attrs: {
                src: "https://youtu.be/dQw4w9WgXcQ",
                width: "1600",
                height: "900",
              },
              children: [],
              selfClosing: true,
            },
          ],
        },
      ],
    };

    const mediaScreen = await render(<MarkdownContent node={mediaDoc} />);
    const mediaTree = mediaScreen.toJSON() as unknown as JsonNode;
    expect(mediaTree.type).toBe("View");
    expect(mediaTree.children).toHaveLength(2);
    expect(mediaTree.children[0].type).toBe("FileComponent");
    expect(
      (mediaTree.children[0].props.node as XmlElementNode).attrs.filename,
    ).toBe("hw.pdf");
    expect(mediaTree.children[1].type).toBe("VideoComponent");
    expect(
      (mediaTree.children[1].props.node as XmlElementNode).attrs.width,
    ).toBe("1600");
  });

  test("renders display and inline LaTeX as single-line $$...$$ and $...$ with transparent math background", async () => {
    (useUniwind as jest.Mock).mockReturnValue({ theme: "dark" });

    const doc: XmlElementNode = {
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
    expect(md).toBe(
      "Given $x = 2$, compute:\n\n$$\\begin{aligned} a &= 1 \\\\ b &= 2 \\end{aligned}$$",
    );
    expect(md.includes("$$\n")).toBe(false);
    expect(needsGfmFlavor(doc)).toBe(true);

    const screen = await render(<MarkdownContent node={doc} />);
    const tree = screen.toJSON() as unknown as JsonNode;
    expect(tree.type).toBe("EnrichedMarkdownText");
    expect(tree.props.flavor).toBe("github");
    expect(
      (tree.props.markdownStyle as { math: { backgroundColor: string } }).math
        .backgroundColor,
    ).toBe("transparent");
    expect(getReaderMarkdownStyle(false).math?.backgroundColor).toBe(
      "transparent",
    );
    expect(getReaderMarkdownStyle(true).math?.backgroundColor).toBe(
      "transparent",
    );
  });

  test("wraps block <spoiler> containers in SpoilerText so lists, headings, code, and math stay intact", async () => {
    const doc: XmlElementNode = {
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

    const screen = await render(<MarkdownContent node={doc} />);
    const tree = screen.toJSON() as unknown as JsonNode;
    expect(tree.type).toBe("View");
    expect(tree.children).toHaveLength(3);
    expect(tree.children[0].type).toBe("EnrichedMarkdownText");
    expect(tree.children[0].props.markdown).toBe("Before spoiler");

    expect(tree.children[1].type).toBe("SpoilerText");
    const innerMarkdown = tree.children[1].children[0];
    expect(innerMarkdown.type).toBe("EnrichedMarkdownText");
    expect(innerMarkdown.props.flavor).toBe("github");
    expect(innerMarkdown.props.markdown).toBe(
      "## Hint\n\n- First step\n\n$$E = mc^2$$",
    );

    expect(tree.children[2].type).toBe("EnrichedMarkdownText");
    expect(tree.children[2].props.markdown).toBe("After spoiler");

    const nestedSpoiler: XmlElementNode = {
      type: "element",
      tag: "blockquote",
      attrs: {},
      children: [doc.children?.[1] as XmlElementNode],
    };
    const nestedMd = edXmlNodeToReaderMarkdown(nestedSpoiler);
    expect(nestedMd).not.toContain("||- ");
    expect(nestedMd).not.toContain("||## ");
    expect(nestedMd).not.toContain("||$$");
    expect(nestedMd).toBe(
      "> ## ||Hint||\n>\n> - ||First step||\n>\n> $$E = mc^2$$",
    );
  });

  test("unwraps react-native-turboxml double-wrapped <document> so spoilers use SpoilerText blur and body text stays 14px", async () => {
    const turboXmlAst: XmlElementNode = {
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

    const screen = await render(<MarkdownContent node={turboXmlAst} />);
    const tree = screen.toJSON() as unknown as JsonNode;
    expect(tree.type).toBe("View");
    expect(tree.children).toHaveLength(2);
    expect(tree.children[0].type).toBe("SpoilerText");
    expect(tree.children[0].children[0].props.markdown).toBe(
      "SpoilerTextTest\n\n- 1",
    );
    expect(tree.children[1].type).toBe("EnrichedMarkdownText");
    expect(tree.children[1].props.markdown).toBe("NonSpoilerTextTest");

    const style = getReaderMarkdownStyle(true);
    expect(style.paragraph?.fontSize).toBe(14);
    expect(style.paragraph?.lineHeight).toBe(16);
    expect(style.list?.fontSize).toBe(14);
    expect(style.list?.lineHeight).toBe(16);
    expect(style.blockquote?.fontSize).toBe(14);
    expect(style.code?.borderColor).toBe("transparent");
    for (const key of ["h1", "h2", "h3", "h4"] as const) {
      expect(style[key]?.fontFamily).toBe("Rokkitt_700Bold");
      expect(style[key]?.fontWeight).toBe("normal");
    }
    expect(style.strong?.fontFamily).toBe("Rokkitt_700Bold");
    expect(style.strong?.fontWeight).toBe("normal");
    expect(style.em?.fontFamily).toBe("Rokkitt_400Regular_Italic");
    expect(style.em?.fontStyle).toBe("normal");
    expect(style.list?.gapWidth).toBe(10);
    expect(style.list?.itemSpacing).toBe(6);
  });

  test("merges shared italic/bold runs without colliding asterisks or trailing spaces", () => {
    const quoteParagraph: XmlElementNode = {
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
    expect(md).toBe(
      "*“Students can request a mark **due to an error**, or that they **do not agree**”.*",
    );
    expect(md).not.toContain("****");

    const spaced: XmlElementNode = {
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
    expect(edXmlNodeToReaderMarkdown(spaced)).toBe("*hello*  **world** ");
  });

  test("preserves indentation for quote blocks and leading nested-list-only bullet items", async () => {
    const doc: XmlElementNode = {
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
                  children: [
                    { type: "text", value: "Section 5.1 states that:" },
                  ],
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
                  children: [
                    { type: "text", value: "If you have questions..." },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const screen = await render(<MarkdownContent node={doc} />);
    const tree = screen.toJSON() as unknown as JsonNode;
    expect(tree.type).toBe("View");
    expect(tree.children).toHaveLength(4);
    expect(tree.children[0].props.markdown).toBe("- Section 5.1 states that:");
    expect(String(tree.children[1].props.className)).toMatch(/ml-4/);
    expect(String(tree.children[1].props.className)).toMatch(
      /rounded-l-sm rounded-r-2xl/,
    );
    expect(tree.children[2].type).toBe("View");
    expect(tree.children[2].props.className).toBe("ml-4");
    expect(tree.children[2].children[0].props.markdown).toBe(
      "- Therefore...\n- Please also...",
    );
    expect(tree.children[3].props.markdown).toBe("- If you have questions...");
  });
});
