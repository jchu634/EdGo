import fs from "node:fs";
import path from "node:path";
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
import {
  CALLOUT_REGISTRY,
  CALLOUT_TYPES,
  getCodeLanguageLabel,
  getShikiLanguage,
  LANGUAGE_REGISTRY,
  normalizeCodeLanguage,
} from "@/src/lib/document/registries";
import { serializeXmlNode } from "@/src/lib/document/xmlAst";
import { parseXml } from "@/src/lib/document/xmlParser";

const DOC_DIR = path.join(process.cwd(), "src", "lib", "document");

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function extractImportSpecifiers(source: string): string[] {
  const specs: string[] = [];
  const re =
    /(?:import|export)\s+(?:type\s+)?[\s\S]*?\s+from\s+["']([^"']+)["']/g;
  for (const match of source.matchAll(re)) {
    specs.push(match[1]);
  }
  return specs;
}

describe("Document package architectural invariants", () => {
  test("src/lib/document/* has zero React/UI imports and zero circular dependencies", () => {
    const files = listSourceFiles(DOC_DIR);
    expect(files.length).toBeGreaterThanOrEqual(7);

    const graph = new Map<string, string[]>();
    const uiOffenders: string[] = [];

    for (const file of files) {
      const rel = path.relative(process.cwd(), file).split(path.sep).join("/");
      const src = fs.readFileSync(file, "utf8");
      const specs = extractImportSpecifiers(src);
      const docDeps: string[] = [];

      for (const spec of specs) {
        if (
          spec === "react" ||
          spec === "react-native" ||
          spec.startsWith("@/src/components/") ||
          spec.startsWith("@/src/providers/") ||
          spec.startsWith("react-native-")
        ) {
          uiOffenders.push(`${rel} -> ${spec}`);
        }
        if (spec.startsWith("@/src/lib/document/")) {
          docDeps.push(`${spec.slice(2)}.ts`);
        }
      }
      graph.set(rel, docDeps);
    }

    expect(uiOffenders).toEqual([]);

    // DFS cycle detection across src/lib/document/*
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const cycles: string[] = [];

    const visit = (node: string, trail: string[]) => {
      if (visiting.has(node)) {
        cycles.push([...trail, node].join(" -> "));
        return;
      }
      if (visited.has(node)) return;
      visiting.add(node);
      for (const dep of graph.get(node) ?? []) {
        visit(dep, [...trail, node]);
      }
      visiting.delete(node);
      visited.add(node);
    };

    for (const node of graph.keys()) {
      visit(node, []);
    }
    expect(cycles).toEqual([]);
  });

  test("only src/lib/document/xmlParser.ts parses XML strings and normalizes double <document> roots", () => {
    const doubleDoc =
      '<document version="2.0"><document version="2.0"><paragraph>Hello &amp; &#x2764;</paragraph></document></document>';
    const ast = parseXml(doubleDoc);
    expect(ast).not.toBeNull();
    expect(ast?.type).toBe("document");
    expect(ast?.tag).toBe("document");
    expect(ast?.children).toHaveLength(1);
    expect(ast?.children[0].type).toBe("element");
    if (ast?.children[0].type === "element") {
      expect(ast.children[0].tag).toBe("paragraph");
    }
    expect(edXmlToPlaintext(doubleDoc)).toBe("Hello & ❤");
  });

  test("canonical LANGUAGE_REGISTRY and CALLOUT_REGISTRY have unique codes, aliases, and complete metadata", () => {
    const seenCodes = new Set<string>();
    const seenAliases = new Set<string>();
    for (const entry of LANGUAGE_REGISTRY) {
      expect(seenCodes.has(entry.code)).toBe(false);
      seenCodes.add(entry.code);
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.shikiLang.length).toBeGreaterThan(0);
      for (const alias of entry.aliases) {
        expect(seenAliases.has(alias)).toBe(false);
        expect(seenCodes.has(alias)).toBe(false);
        seenAliases.add(alias);
        expect(normalizeCodeLanguage(alias)).toBe(entry.code);
      }
    }
    expect(getCodeLanguageLabel("python")).toBe("Python");
    expect(getCodeLanguageLabel("ts")).toBe("TypeScript");
    expect(getShikiLanguage("cpp")).toBe("cpp");
    expect(getShikiLanguage("bash")).toBe("shellscript");

    for (const type of CALLOUT_TYPES) {
      const spec = CALLOUT_REGISTRY[type];
      expect(spec.type).toBe(type);
      expect(spec.label.length).toBeGreaterThan(0);
      expect(spec.admonition.length).toBeGreaterThan(0);
      expect(spec.lightTextColor).toMatch(/^#/);
      expect(spec.darkTextColor).toMatch(/^#/);
    }
  });
});

describe("Edit-mode round-trip escaping and dynamic fences", () => {
  test("preserves literal *, _, `, ```, ~~, ||, $, [label](url), and backslashes across XML -> Markdown -> XML round-trip", () => {
    const cases = [
      '<document version="2.0"><paragraph>Math: 2 * 3 * 4 and **not bold** and *not italic*</paragraph></document>',
      '<document version="2.0"><paragraph>Underscores: _not underlined_, __also literal__, foo__bar, and snake_case_var</paragraph></document>',
      '<document version="2.0"><paragraph>Backticks: `not code` and ```not a fence``` in prose</paragraph></document>',
      '<document version="2.0"><paragraph>More punctuation: ~~not strike~~, ||not spoiler||, $not math$, [not a link](https://example.com), and literal \\*star\\*</paragraph></document>',
      '<document version="2.0"><paragraph>Inline code with backticks: <code>use `x` or ``y`` here</code></paragraph></document>',
    ];

    for (const originalXml of cases) {
      const editorMd = edXmlToMarkdown(originalXml);
      // snake_case_var should remain human-readable without backslashes
      if (originalXml.includes("snake_case_var")) {
        expect(editorMd).toContain("snake_case_var");
      }
      const roundTrippedXml = markdownToEdXml(editorMd);
      expect(roundTrippedXml).toBe(originalXml);

      // EditorBlock[] round-trip + 1-hop AST conversion stay identical
      const blocks = parseMarkdownToEditorBlocks(editorMd);
      expect(serializeXmlNode(editorBlocksToXmlAst(blocks))).toBe(originalXml);
    }
  });

  test("supports dynamic 4+ backtick fences for code blocks containing triple backticks", () => {
    const codeWithTicks = [
      "Here is a fenced markdown example:",
      "```py",
      "print('nested')",
      "```",
      "Done.",
    ].join("\n");
    const originalXml =
      '<document version="2.0">' +
      `<snippet language="txt" runnable="false"><snippet-file id="code">${codeWithTicks.replace(/'/g, "&apos;")}</snippet-file></snippet>` +
      "</document>";

    const editorMd = edXmlToMarkdown(originalXml);
    expect(editorMd.startsWith("````txt\n")).toBe(true);
    expect(editorMd.endsWith("\n````")).toBe(true);

    // Markdown -> XML round-trip preserves inner triple backticks
    expect(markdownToEdXml(editorMd)).toBe(originalXml);

    // EditorBlock[] parse -> serialize -> 1-hop AST preserves inner triple backticks
    const blocks = parseMarkdownToEditorBlocks(editorMd);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].kind).toBe("codeblock");
    if (blocks[0].kind === "codeblock") {
      expect(blocks[0].code).toBe(codeWithTicks);
    }
    expect(serializeEditorBlocksToMarkdown(blocks)).toBe(editorMd);
    expect(serializeXmlNode(editorBlocksToXmlAst(blocks))).toBe(originalXml);
  });

  test("readerChunks splits file/video natively and AST needsGfmFlavor avoids regex false positives", () => {
    const plainWithDollarText = parseXml(
      '<document version="2.0"><paragraph>Costs $$50 in plain text and ```not a fence</paragraph></document>',
    );
    expect(plainWithDollarText).not.toBeNull();
    if (!plainWithDollarText) return;
    // Plain paragraph text containing literal $$ or ``` does not require GFM flavor
    expect(needsGfmFlavor(plainWithDollarText)).toBe(false);

    const mediaDoc = parseXml(
      '<document version="2.0">' +
        "<paragraph>Intro</paragraph>" +
        '<file url="https://static.edusercontent.com/a.pdf" filename="a.pdf"/>' +
        '<figure><video src="https://youtu.be/abc123XYZ" width="640" height="360"/></figure>' +
        "</document>",
    );
    expect(mediaDoc).not.toBeNull();
    if (!mediaDoc) return;
    const chunks = splitDocumentIntoReaderChunks(mediaDoc);
    expect(chunks.map((c) => c.kind)).toEqual(["markdown", "file", "video"]);
  });
});

describe("Bundle & syntax highlighting invariants", () => {
  test("SHIKI_LANG_MODULES stays 1:1 with LANGUAGE_REGISTRY non-text shikiLang entries", () => {
    const registryLangs = new Set(
      LANGUAGE_REGISTRY.map((entry) => entry.shikiLang).filter(
        (lang) => lang !== "text",
      ),
    );
    const hpSource = fs.readFileSync(
      path.join(process.cwd(), "src/providers/highlightProvider.tsx"),
      "utf8",
    );
    const modBlock = hpSource.match(
      /SHIKI_LANG_MODULES[\s\S]*?=\s*\{([\s\S]*?)\};/,
    )?.[1];
    expect(modBlock).toBeDefined();
    const providerLangs = new Set(
      [
        ...(modBlock ?? "").matchAll(
          /^\s*(?:"([^"]+)"|([a-z0-9-]+)):\s*\(\)\s*=>/gm,
        ),
      ].map((m) => m[1] ?? m[2]),
    );

    expect([...registryLangs].sort()).toEqual([...providerLangs].sort());
  });

  test("no source file barrel-imports @expo/vector-icons", () => {
    const offenders: string[] = [];
    const barrelImport = /from\s+["']@expo\/vector-icons["']/;
    for (const root of ["app", "src"]) {
      for (const file of listSourceFiles(path.join(process.cwd(), root))) {
        const src = fs.readFileSync(file, "utf8");
        if (barrelImport.test(src)) {
          offenders.push(path.relative(process.cwd(), file));
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
