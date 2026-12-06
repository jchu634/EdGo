import {
  editorBlocksToXmlAst,
  parseMarkdownToEditorBlocks,
  serializeEditorBlocksToMarkdown,
} from "@/src/lib/document/editorBlocks";
import {
  edXmlToMarkdown,
  edXmlToPlaintext,
  markdownToEdXml,
} from "@/src/lib/document/markdownToXml";
import {
  needsGfmFlavor,
  splitDocumentIntoReaderChunks,
} from "@/src/lib/document/readerChunks";
import { serializeXmlNode } from "@/src/lib/document/xmlAst";
import { parseXml } from "@/src/lib/document/xmlParser";
import { edXmlNodeToReaderMarkdown } from "@/src/lib/document/xmlToMarkdown";
import {
  clearAllDrafts,
  type Draft,
  type EditCommentDraft,
  type EditThreadDraft,
  getDraft,
  listAllDrafts,
  makeEditCommentDraftKey,
  makeEditThreadDraftKey,
  makeNewCommentDraftKey,
  makeNewThreadDraftKey,
  type NewCommentDraft,
  type NewThreadDraft,
  saveDraft,
  setDraftsStoreForTesting,
} from "@/src/lib/drafts";
import {
  buildMediumThreadFixture,
  buildMegathreadFixture,
  buildSmallPostFixture,
  GOLDEN_ED_XML_CASES,
} from "@/tests/fixtures/edXmlFixtures";

function createMemoryStore() {
  const map = new Map<string, string>();
  return {
    getString: (k: string) => map.get(k),
    set: (k: string, v: string) => {
      map.set(k, v);
    },
    remove: (k: string) => {
      map.delete(k);
    },
    getAllKeys: () => Array.from(map.keys()),
  };
}

describe("Transition 6 characterization: golden Ed XML fixtures", () => {
  test("synthetic fixture budgets match ~2 KB post, ~20 KB medium thread (25 comments), and ~150-200 KB megathread", () => {
    const small = buildSmallPostFixture();
    expect(small.totalBytes).toBeGreaterThanOrEqual(1_500);
    expect(small.totalBytes).toBeLessThanOrEqual(3_500);

    const medium = buildMediumThreadFixture();
    expect(medium.commentXmls).toHaveLength(25);
    expect(medium.totalBytes).toBeGreaterThanOrEqual(15_000);
    expect(medium.totalBytes).toBeLessThanOrEqual(30_000);

    const mega = buildMegathreadFixture();
    expect(mega.totalBytes).toBeGreaterThanOrEqual(140_000);
    expect(mega.totalBytes).toBeLessThanOrEqual(220_000);
  });

  test("golden Ed XML cases lock in reader Markdown, chunk splitting, and editor round-trips", () => {
    const readerOutputs: Record<string, string> = {};
    const editorOutputs: Record<string, string> = {};
    const chunkSummaries: Record<string, string[]> = {};

    const astsById: Record<
      string,
      NonNullable<ReturnType<typeof parseXml>>
    > = {};

    for (const fixture of GOLDEN_ED_XML_CASES) {
      const ast = parseXml(fixture.xml);
      expect(ast).not.toBeNull();
      if (!ast) continue;
      astsById[fixture.id] = ast;

      const readerMd = edXmlNodeToReaderMarkdown(ast, fixture.context);
      readerOutputs[fixture.id] = readerMd;

      const chunks = splitDocumentIntoReaderChunks(ast);
      chunkSummaries[fixture.id] = chunks.map((c) => c.kind);

      const editorMd = edXmlToMarkdown(fixture.xml);
      editorOutputs[fixture.id] = editorMd;

      // EditorBlock[] round-trip is idempotent and produces identical Ed XML
      const blocks = parseMarkdownToEditorBlocks(editorMd);
      const reserializedMd = serializeEditorBlocksToMarkdown(blocks);
      expect(
        serializeEditorBlocksToMarkdown(
          parseMarkdownToEditorBlocks(reserializedMd),
        ),
      ).toBe(reserializedMd);

      // 1-hop editorBlocksToXmlAst matches full Markdown -> XML serialization
      const roundTrippedXml = markdownToEdXml(editorMd);
      expect(markdownToEdXml(reserializedMd)).toBe(roundTrippedXml);
      expect(serializeXmlNode(editorBlocksToXmlAst(blocks))).toBe(
        roundTrippedXml,
      );
      const roundTrippedAst = parseXml(roundTrippedXml);
      expect(roundTrippedAst).not.toBeNull();
      expect(roundTrippedAst?.tag).toBe("document");
      expect(edXmlToPlaintext(roundTrippedXml).length).toBeGreaterThan(0);
    }

    // Lock exact expected reader outputs for key constructs so Transition 6a/6b
    // cannot silently drift formatting, auto-linking, entity decoding, or chunking.
    expect(readerOutputs["inline-marks-links-entities"]).toBe(
      "See [#42](edgo-thread://101/42) & **Assignment 3** (*updated*, _mandatory_) — check `a < b && c > 0`, [the spec](https://example.edu/spec?x=1&y=2), or email [staff@example.edu](mailto:staff@example.edu).",
    );
    expect(chunkSummaries["callouts-and-spoilers"]).toEqual([
      "callout",
      "callout",
      "callout",
      "callout",
      "spoiler",
    ]);
    expect(chunkSummaries["snippets-websnippet-media"]).toContain(
      "web-snippet",
    );
    expect(chunkSummaries["snippets-websnippet-media"]).toContain("file");
    expect(chunkSummaries["snippets-websnippet-media"]).toContain("video");
    expect(readerOutputs["snippets-websnippet-media"]).toContain("```py~rl\n");
    expect(readerOutputs["snippets-websnippet-media"]).toContain(
      "ed-img:800x400",
    );
    expect(needsGfmFlavor(astsById["table-and-display-math"])).toBe(true);
    expect(readerOutputs["table-and-display-math"]).toContain(
      "| Algorithm | Time | Space |",
    );
    expect(readerOutputs["table-and-display-math"]).toContain(
      "$$\\begin{aligned} T(n) &= 2T(n/2) + \\Theta(n) \\\\ &= \\Theta(n \\log n) \\end{aligned}$$",
    );
    expect(editorOutputs["callouts-and-spoilers"]).toContain("> [!NOTE]");
    expect(editorOutputs["callouts-and-spoilers"]).toContain("> [!WARNING]");
    expect(editorOutputs["callouts-and-spoilers"]).toContain("> [!TIP]");
    expect(editorOutputs["callouts-and-spoilers"]).toContain("> [!CAUTION]");
  });

  test("megathread fixture parses, converts to reader/editor Markdown, and round-trips EditorBlock[] cleanly", () => {
    const mega = buildMegathreadFixture();
    const allDocs = [mega.threadXml, ...mega.commentXmls];

    let totalChunks = 0;
    let webSnippetChunks = 0;
    let calloutChunks = 0;
    let spoilerChunks = 0;

    for (const xml of allDocs) {
      const ast = parseXml(xml);
      expect(ast).not.toBeNull();
      if (!ast) continue;

      const chunks = splitDocumentIntoReaderChunks(ast);
      totalChunks += chunks.length;
      for (const c of chunks) {
        if (c.kind === "web-snippet") webSnippetChunks += 1;
        if (c.kind === "callout") calloutChunks += 1;
        if (c.kind === "spoiler") spoilerChunks += 1;
      }

      const readerMd = edXmlNodeToReaderMarkdown(ast, {
        courseId: 101,
        maxThreadNumber: 500,
      });
      expect(readerMd.length).toBeGreaterThan(0);
      expect(needsGfmFlavor(ast)).toBe(true);
    }

    expect(totalChunks).toBeGreaterThan(200);
    expect(webSnippetChunks).toBeGreaterThanOrEqual(14);
    expect(calloutChunks).toBeGreaterThanOrEqual(92);
    expect(spoilerChunks).toBeGreaterThanOrEqual(92);

    // Editor round-trip on the full megathread root post
    const threadMd = edXmlToMarkdown(mega.threadXml);
    const blocks = parseMarkdownToEditorBlocks(threadMd);
    expect(blocks.some((b) => b.kind === "callout")).toBe(true);
    expect(blocks.some((b) => b.kind === "codeblock")).toBe(true);
    expect(blocks.some((b) => b.kind === "websnippet")).toBe(true);
    expect(blocks.some((b) => b.kind === "image")).toBe(true);
    expect(blocks.some((b) => b.kind === "video")).toBe(true);
    expect(serializeEditorBlocksToMarkdown(blocks)).toBe(threadMd);
  });
});

describe("Transition 7 draft compatibility: all persisted draft shapes", () => {
  afterEach(() => {
    setDraftsStoreForTesting(null);
  });

  test("persists and restores NewThreadDraft, EditThreadDraft, NewCommentDraft, and EditCommentDraft unchanged", () => {
    const store = createMemoryStore();
    setDraftsStoreForTesting(store);

    const newThread: NewThreadDraft = {
      key: makeNewThreadDraftKey(101, "compat-1"),
      kind: "new-thread",
      draftId: "compat-1",
      courseId: 101,
      threadType: "question",
      title: "Drafted Question",
      category: "Labs",
      subcategory: "Lab 1",
      subsubcategory: "",
      body: "## Heading\n\nBody with **bold** and ```py\nprint(1)\n```",
      editorMode: "markdown",
      isPrivate: true,
      isAnonymous: false,
      isPinned: false,
      isMegathread: false,
      anonymousComments: false,
      updatedAt: 1_700_000_001_000,
    };

    const editThread: EditThreadDraft = {
      key: makeEditThreadDraftKey(101, 444),
      kind: "edit-thread",
      courseId: 101,
      threadId: 444,
      threadNumber: 42,
      threadType: "post",
      title: "Edited Post",
      category: "General",
      subcategory: "",
      subsubcategory: "",
      body: "> [!WARNING]\n> Updated body",
      editorMode: "markdown",
      isPrivate: false,
      isAnonymous: false,
      isPinned: true,
      isMegathread: false,
      anonymousComments: true,
      updatedAt: 1_700_000_002_000,
    };

    const newComment: NewCommentDraft = {
      key: makeNewCommentDraftKey(101, 444, 777),
      kind: "new-comment",
      courseId: 101,
      threadId: 444,
      threadNumber: 42,
      threadTitle: "Edited Post",
      parentCommentId: 777,
      parentAuthorName: "Alice",
      commentType: "comment",
      body: "Reply with ||spoiler|| and $x^2$",
      editorMode: "markdown",
      isAnonymous: true,
      isPrivate: false,
      updatedAt: 1_700_000_003_000,
    };

    const editComment: EditCommentDraft = {
      key: makeEditCommentDraftKey(101, 444, 888),
      kind: "edit-comment",
      courseId: 101,
      threadId: 444,
      threadNumber: 42,
      threadTitle: "Edited Post",
      commentId: 888,
      commentType: "answer",
      body: "Revised answer body",
      editorMode: "markdown",
      isAnonymous: false,
      isPrivate: true,
      updatedAt: 1_700_000_004_000,
    };

    const fixtures: Draft[] = [newThread, editThread, newComment, editComment];
    for (const draft of fixtures) {
      saveDraft(draft);
    }

    expect(listAllDrafts()).toHaveLength(4);
    for (const draft of fixtures) {
      expect(getDraft(draft.key)).toEqual(draft);
    }

    clearAllDrafts();
    expect(listAllDrafts()).toHaveLength(0);
  });
});
