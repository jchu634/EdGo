/**
 * Reproducible local baseline benchmark for EdGo Transition 5 / 6b / 8.
 *
 * Run with:
 *   pnpm exec jest --testMatch "<rootDir>/scripts/bench-baselines.test.tsx" --verbose
 *
 * Measures:
 *  - Pure-JS XML parse time (`parseEdXmlToAst`) on small (~2 KB), medium (~20 KB),
 *    and megathread (~180 KB) fixtures.
 *  - Reader Markdown serialization + chunk splitting time.
 *  - React Profiler mount commit time rendering the megathread (thread + 80 comments)
 *    through `<MarkdownContent>`.
 */
import { performance } from "node:perf_hooks";
import { render } from "@testing-library/react-native";
import React from "react";
import { View } from "react-native";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("phosphor-react-native", () => {
  const ReactMod = require("react");
  return new Proxy(
    {},
    {
      get(_target, prop) {
        return (props: Record<string, unknown>) =>
          ReactMod.createElement(String(prop), props);
      },
    },
  );
});
jest.mock("react-native-enriched-markdown", () => ({
  EnrichedMarkdownText: "EnrichedMarkdownText",
}));
jest.mock("@/src/components/CodeBlock", () => "CodeBlock");
jest.mock("@/src/components/ContentImage", () => "ContentImage");
jest.mock("@/src/components/FileComponent", () => "FileComponent");
jest.mock("@/src/components/SpoilerText", () => {
  const ReactMod = require("react");
  return (props: Record<string, unknown>) =>
    ReactMod.createElement("SpoilerText", props);
});
jest.mock("@/src/components/VideoComponent", () => "VideoComponent");
jest.mock("@/src/components/WebSnippetComponent", () => "WebSnippetComponent");
jest.mock("@/src/providers/modalProvider", () => ({
  useLinkTextContext: () => ({ openLink: jest.fn(), showMenu: jest.fn() }),
}));

import MarkdownContent from "@/src/components/MarkdownContent";
import { parseMarkdownToEditorBlocks } from "@/src/lib/document/editorBlocks";
import { edXmlToMarkdown } from "@/src/lib/document/markdownToXml";
import { splitDocumentIntoReaderChunks } from "@/src/lib/document/readerChunks";
import type { XmlElementNode } from "@/src/lib/document/xmlAst";
import { parseXml } from "@/src/lib/document/xmlParser";
import { edXmlNodeToReaderMarkdown } from "@/src/lib/document/xmlToMarkdown";
import {
  buildMediumThreadFixture,
  buildMegathreadFixture,
  buildSmallPostFixture,
  type SyntheticThreadFixture,
} from "@/tests/fixtures/edXmlFixtures";

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function measureFixture(fixture: SyntheticThreadFixture, iterations: number) {
  const allXmls = [fixture.threadXml, ...fixture.commentXmls];
  // Warmup
  for (const xml of allXmls) {
    const ast = parseXml(xml);
    if (ast) {
      splitDocumentIntoReaderChunks(ast);
      edXmlNodeToReaderMarkdown(ast, { courseId: 101, maxThreadNumber: 500 });
    }
  }

  const parseTimes: number[] = [];
  const readerTimes: number[] = [];
  let lastAsts: XmlElementNode[] = [];

  for (let iter = 0; iter < iterations; iter++) {
    const t0 = performance.now();
    const asts: XmlElementNode[] = [];
    for (const xml of allXmls) {
      const ast = parseXml(xml);
      if (ast) asts.push(ast);
    }
    const t1 = performance.now();
    for (const ast of asts) {
      splitDocumentIntoReaderChunks(ast);
      edXmlNodeToReaderMarkdown(ast, { courseId: 101, maxThreadNumber: 500 });
    }
    const t2 = performance.now();
    parseTimes.push(t1 - t0);
    readerTimes.push(t2 - t1);
    lastAsts = asts;
  }

  // Editor pipeline on the root post
  const tEd0 = performance.now();
  const editorMd = edXmlToMarkdown(fixture.threadXml);
  const blocks = parseMarkdownToEditorBlocks(editorMd);
  const editorMs = performance.now() - tEd0;

  return {
    id: fixture.id,
    docs: allXmls.length,
    totalBytes: fixture.totalBytes,
    parseMedianMs: Number(median(parseTimes).toFixed(2)),
    readerMdMedianMs: Number(median(readerTimes).toFixed(2)),
    editorRoundTripMs: Number(editorMs.toFixed(2)),
    editorBlockCount: blocks.length,
    asts: lastAsts,
  };
}

describe("Transition 5 baseline benchmarks", () => {
  test("measures XML parse, Markdown transform, and megathread React mount commit", async () => {
    const small = measureFixture(buildSmallPostFixture(), 15);
    const medium = measureFixture(buildMediumThreadFixture(), 10);
    const mega = measureFixture(buildMegathreadFixture(), 7);

    // Measure React Profiler commit time mounting the full megathread (1 thread + 80 comments)
    const commitDurations: number[] = [];
    const baseDurations: number[] = [];

    for (let run = 0; run < 3; run++) {
      let actualDuration = 0;
      let baseDuration = 0;
      const screen = await render(
        <React.Profiler
          id="megathread"
          onRender={(_id, _phase, actual, base) => {
            actualDuration += actual;
            baseDuration += base;
          }}
        >
          <View>
            {mega.asts.map((ast, idx) => (
              <MarkdownContent
                key={`doc-${
                  // biome-ignore lint/suspicious/noArrayIndexKey: static benchmark fixture list
                  idx
                }`}
                node={ast}
                context={{ courseId: 101, maxThreadNumber: 500 }}
              />
            ))}
          </View>
        </React.Profiler>,
      );
      commitDurations.push(actualDuration);
      baseDurations.push(baseDuration);
      await screen.unmount();
    }

    const summary = {
      nodeVersion: process.version,
      fixtures: [small, medium, mega].map(({ asts: _asts, ...rest }) => rest),
      megathreadReactMount: {
        docsRendered: mega.asts.length,
        actualCommitMedianMs: Number(median(commitDurations).toFixed(2)),
        baseCommitMedianMs: Number(median(baseDurations).toFixed(2)),
        runsMs: commitDurations.map((v) => Number(v.toFixed(2))),
      },
    };

    console.log(`BASELINE_JSON=${JSON.stringify(summary)}`);
    expect(mega.asts.length).toBe(81);
  });
});
