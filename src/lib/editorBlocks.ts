import type { EdCalloutType } from "@/src/lib/edDocument";

export interface CodeLanguageOption {
  code: string;
  label: string;
}

export const CODE_LANGUAGE_OPTIONS: CodeLanguageOption[] = [
  { code: "py", label: "Python" },
  { code: "js", label: "JavaScript" },
  { code: "ts", label: "TypeScript" },
  { code: "c", label: "C" },
  { code: "cc", label: "C++" },
  { code: "java", label: "Java" },
  { code: "sh", label: "Bash" },
  { code: "sql", label: "SQL (Postgres)" },
  { code: "sqlite", label: "SQLite" },
  { code: "html", label: "HTML" },
  { code: "css", label: "CSS" },
  { code: "json", label: "JSON" },
  { code: "go", label: "Go" },
  { code: "rs", label: "Rust" },
  { code: "hs", label: "Haskell" },
  { code: "r", label: "R" },
  { code: "rb", label: "Ruby" },
  { code: "cs", label: "C#" },
  { code: "swift", label: "Swift" },
  { code: "kt", label: "Kotlin" },
  { code: "php", label: "PHP" },
  { code: "tex", label: "LaTeX" },
  { code: "yaml", label: "YAML" },
  { code: "txt", label: "Plain Text" },
];

const LANG_ALIAS_MAP: Record<string, string> = {
  python: "py",
  python3: "py",
  javascript: "js",
  node: "js",
  typescript: "ts",
  cpp: "cc",
  "c++": "cc",
  bash: "sh",
  shell: "sh",
  zsh: "sh",
  rust: "rs",
  haskell: "hs",
  ruby: "rb",
  csharp: "cs",
  kotlin: "kt",
  latex: "tex",
  text: "txt",
  plaintext: "txt",
};

const LANG_LABEL_MAP = new Map(
  CODE_LANGUAGE_OPTIONS.map((opt) => [opt.code, opt.label]),
);

export function normalizeCodeLanguage(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (!lower) return "";
  return LANG_ALIAS_MAP[lower] ?? lower;
}

export function getCodeLanguageLabel(code: string): string {
  const normalized = normalizeCodeLanguage(code);
  if (!normalized) return "Plain Text";
  return LANG_LABEL_MAP.get(normalized) ?? normalized.toUpperCase();
}

export const CALLOUT_CYCLE: EdCalloutType[] = [
  "info",
  "warning",
  "success",
  "error",
];

export const CALLOUT_LABELS: Record<EdCalloutType, string> = {
  info: "Info",
  warning: "Warning",
  success: "Success",
  error: "Error",
};

const CALLOUT_TO_ADMONITION: Record<EdCalloutType, string> = {
  info: "NOTE",
  warning: "WARNING",
  success: "TIP",
  error: "CAUTION",
};

const ADMONITION_TO_CALLOUT: Record<string, EdCalloutType> = {
  NOTE: "info",
  IMPORTANT: "info",
  WARNING: "warning",
  TIP: "success",
  CAUTION: "error",
};

export function sanitizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(?:https?:|mailto:)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export type EditorBlock =
  | { id: string; kind: "rich"; markdown: string }
  | { id: string; kind: "quote"; markdown: string }
  | {
      id: string;
      kind: "callout";
      calloutType: EdCalloutType;
      markdown: string;
    }
  | { id: string; kind: "codeblock"; language: string; code: string }
  | { id: string; kind: "math"; latex: string }
  | { id: string; kind: "passthrough"; rawXml: string };

let nextBlockSeq = 1;
export function createBlockId(prefix = "blk"): string {
  nextBlockSeq += 1;
  return `${prefix}-${nextBlockSeq}`;
}

const PASSTHROUGH_BLOCK_RE =
  /^<(?:figure|image|file|video|web-snippet|iframe|table)\b[\s\S]*>$/i;

/**
 * Escapes inline backtick spans when loading into `EnrichedMarkdownTextInput`
 * so its MD4C importer preserves literal backticks rather than stripping them.
 */
export function toInputMarkdown(markdown: string): string {
  return markdown.replace(/(?<!\\)`([^`\n]+)(?<!\\)`/g, "\\`$1\\`");
}

/**
 * Restores escaped inline backtick pairs emitted by `EnrichedMarkdownTextInput`
 * back into standard Markdown inline code spans.
 */
export function fromInputMarkdown(markdown: string): string {
  return markdown.replace(/\\`([^`\n]+?)\\`/g, "`$1`");
}

export function parseMarkdownToEditorBlocks(markdown: string): EditorBlock[] {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: EditorBlock[] = [];
  let richLines: string[] = [];

  const flushRich = () => {
    // Trim leading/trailing blank lines around special blocks
    while (richLines.length > 0 && richLines[0].trim() === "") {
      richLines.shift();
    }
    while (
      richLines.length > 0 &&
      richLines[richLines.length - 1].trim() === ""
    ) {
      richLines.pop();
    }
    if (richLines.length > 0) {
      blocks.push({
        id: createBlockId("rich"),
        kind: "rich",
        markdown: richLines.join("\n"),
      });
    }
    richLines = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Preserved raw XML media block on its own line
    if (PASSTHROUGH_BLOCK_RE.test(trimmed)) {
      flushRich();
      blocks.push({
        id: createBlockId("media"),
        kind: "passthrough",
        rawXml: trimmed,
      });
      i += 1;
      continue;
    }

    // Fenced code block: ```lang ... ```
    const fenceMatch = /^```([^\s`]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      flushRich();
      const language = normalizeCodeLanguage(fenceMatch[1] ?? "");
      i += 1;
      const codeLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== "```") {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim() === "```") {
        i += 1;
      }
      blocks.push({
        id: createBlockId("code"),
        kind: "codeblock",
        language,
        code: codeLines.join("\n"),
      });
      continue;
    }

    // Display math block: $$latex$$ or multi-line $$ ... $$
    if (trimmed.startsWith("$$")) {
      const singleLineMatch = /^\$\$(.+?)\$\$\s*$/.exec(trimmed);
      if (singleLineMatch && singleLineMatch[1].trim().length > 0) {
        flushRich();
        blocks.push({
          id: createBlockId("math"),
          kind: "math",
          latex: singleLineMatch[1].trim(),
        });
        i += 1;
        continue;
      }
      if (trimmed === "$$") {
        flushRich();
        i += 1;
        const mathLines: string[] = [];
        while (i < lines.length && lines[i].trim() !== "$$") {
          mathLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length && lines[i].trim() === "$$") {
          i += 1;
        }
        const latex = mathLines.join("\n").trim();
        if (latex.length > 0) {
          blocks.push({
            id: createBlockId("math"),
            kind: "math",
            latex,
          });
        }
        continue;
      }
    }

    // Legacy fenced callout: :::info ... :::
    const containerMatch = /^:::(info|warning|success|error)\s*$/i.exec(
      trimmed,
    );
    if (containerMatch) {
      flushRich();
      const calloutType = containerMatch[1].toLowerCase() as EdCalloutType;
      i += 1;
      const bodyLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== ":::") {
        bodyLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim() === ":::") {
        i += 1;
      }
      blocks.push({
        id: createBlockId("callout"),
        kind: "callout",
        calloutType,
        markdown: bodyLines.join("\n").trim(),
      });
      continue;
    }

    // Legacy fenced spoiler: :::spoiler ... ::: -> convert to inline ||...|| in rich block
    if (/^:::spoiler\s*$/i.test(trimmed)) {
      i += 1;
      const bodyLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== ":::") {
        bodyLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim() === ":::") {
        i += 1;
      }
      for (const bl of bodyLines) {
        richLines.push(bl.trim() ? `||${bl.trim()}||` : "");
      }
      continue;
    }

    // Legacy >! spoiler lines -> convert to ||...|| in rich block
    if (/^>!\s?/.test(trimmed)) {
      const inner = trimmed.replace(/^>!\s?/, "").trim();
      if (inner) richLines.push(`||${inner}||`);
      i += 1;
      continue;
    }

    // Blockquote or GitHub Admonition callout: > [!NOTE] ... or > text
    if (/^>\s?/.test(trimmed)) {
      flushRich();
      const quoteLines: string[] = [];
      while (
        i < lines.length &&
        /^>\s?/.test(lines[i].trim()) &&
        !/^>!\s?/.test(lines[i].trim())
      ) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      const admonitionMatch =
        quoteLines.length > 0
          ? /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i.exec(
              quoteLines[0].trim(),
            )
          : null;
      if (admonitionMatch) {
        const calloutType =
          ADMONITION_TO_CALLOUT[admonitionMatch[1].toUpperCase()] ?? "info";
        blocks.push({
          id: createBlockId("callout"),
          kind: "callout",
          calloutType,
          markdown: quoteLines.slice(1).join("\n").trim(),
        });
      } else {
        blocks.push({
          id: createBlockId("quote"),
          kind: "quote",
          markdown: quoteLines.join("\n").trim(),
        });
      }
      continue;
    }

    richLines.push(line);
    i += 1;
  }

  flushRich();

  if (blocks.length === 0) {
    return [{ id: createBlockId("rich"), kind: "rich", markdown: "" }];
  }
  return blocks;
}

export function serializeEditorBlocksToMarkdown(
  blocks: readonly EditorBlock[],
): string {
  const parts: string[] = [];

  for (const block of blocks) {
    switch (block.kind) {
      case "rich": {
        const trimmed = block.markdown.trim();
        if (trimmed.length > 0) {
          parts.push(block.markdown.replace(/^\n+|\n+$/g, ""));
        }
        break;
      }
      case "quote": {
        const body = block.markdown.replace(/^\n+|\n+$/g, "");
        if (body.length > 0) {
          parts.push(
            body
              .split("\n")
              .map((l) => (l.length > 0 ? `> ${l}` : ">"))
              .join("\n"),
          );
        }
        break;
      }
      case "callout": {
        const admonition = CALLOUT_TO_ADMONITION[block.calloutType] ?? "NOTE";
        const body = block.markdown.replace(/^\n+|\n+$/g, "");
        if (body.length > 0) {
          const quoted = body
            .split("\n")
            .map((l) => (l.length > 0 ? `> ${l}` : ">"))
            .join("\n");
          parts.push(`> [!${admonition}]\n${quoted}`);
        }
        break;
      }
      case "codeblock": {
        const lang = normalizeCodeLanguage(block.language);
        parts.push(`\`\`\`${lang}\n${block.code}\n\`\`\``);
        break;
      }
      case "math": {
        const latex = block.latex.trim();
        if (latex.length > 0) {
          parts.push(`$$${latex}$$`);
        }
        break;
      }
      case "passthrough": {
        const raw = block.rawXml.trim();
        if (raw.length > 0) {
          parts.push(raw);
        }
        break;
      }
    }
  }

  return parts.join("\n\n");
}
