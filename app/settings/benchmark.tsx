import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { parseXml } from "react-native-turboxml";
import MarkdownContent from "@/src/components/MarkdownContent";
import {
  buildMediumThreadFixture,
  buildMegathreadFixture,
  buildSmallPostFixture,
  type SyntheticThreadFixture,
} from "@/src/lib/baselineFixtures";
import { edXmlToMarkdown, parseEdXmlToAst } from "@/src/lib/edDocument";
import { parseMarkdownToEditorBlocks } from "@/src/lib/editorBlocks";
import {
  edXmlNodeToReaderMarkdown,
  splitDocumentAroundSpoilers,
} from "@/src/lib/readerMarkdown";
import type { XmlElementNode } from "@/src/lib/renderXML";

interface FixtureTiming {
  id: string;
  docs: number;
  totalBytes: number;
  jsParseMedianMs: number;
  jsParseP95Ms: number;
  turboXmlMedianMs: number | null;
  readerMdMedianMs: number;
  editorRoundTripMs: number;
  editorBlockCount: number;
}

interface MountTiming {
  docsRendered: number;
  profilerActualMs: number;
  profilerBaseMs: number;
  mountToFirstFrameMs: number;
}

function nowMs(): number {
  const perf = (globalThis as { performance?: { now: () => number } })
    .performance;
  return perf ? perf.now() : Date.now();
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return Number(sorted[idx].toFixed(2));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const val =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return Number(val.toFixed(2));
}

async function benchmarkFixture(
  fixture: SyntheticThreadFixture,
  iterations: number,
): Promise<{ timing: FixtureTiming; asts: XmlElementNode[] }> {
  const allXmls = [fixture.threadXml, ...fixture.commentXmls];

  // Warmup pure-JS path
  for (const xml of allXmls) {
    const ast = parseEdXmlToAst(xml);
    if (ast) {
      splitDocumentAroundSpoilers(ast);
      edXmlNodeToReaderMarkdown(ast, { courseId: 101, maxThreadNumber: 500 });
    }
  }

  const jsParseRuns: number[] = [];
  const readerRuns: number[] = [];
  let lastAsts: XmlElementNode[] = [];

  for (let i = 0; i < iterations; i++) {
    const t0 = nowMs();
    const asts: XmlElementNode[] = [];
    for (const xml of allXmls) {
      const ast = parseEdXmlToAst(xml);
      if (ast) asts.push(ast);
    }
    const t1 = nowMs();
    for (const ast of asts) {
      splitDocumentAroundSpoilers(ast);
      edXmlNodeToReaderMarkdown(ast, { courseId: 101, maxThreadNumber: 500 });
    }
    const t2 = nowMs();
    jsParseRuns.push(t1 - t0);
    readerRuns.push(t2 - t1);
    lastAsts = asts;
  }

  // Compare against native react-native-turboxml parseXml (async native bridge)
  let turboXmlMedianMs: number | null = null;
  try {
    await Promise.all(allXmls.map((xml) => parseXml(xml))); // warmup
    const turboRuns: number[] = [];
    const turboIterations = Math.min(iterations, 5);
    for (let i = 0; i < turboIterations; i++) {
      const t0 = nowMs();
      await Promise.all(allXmls.map((xml) => parseXml(xml)));
      turboRuns.push(nowMs() - t0);
    }
    turboXmlMedianMs = median(turboRuns);
  } catch (err) {
    console.warn("[EDGO_BASELINE] turboxml benchmark failed:", err);
  }

  const tEd0 = nowMs();
  const editorMd = edXmlToMarkdown(fixture.threadXml);
  const blocks = parseMarkdownToEditorBlocks(editorMd);
  const editorRoundTripMs = Number((nowMs() - tEd0).toFixed(2));

  return {
    timing: {
      id: fixture.id,
      docs: allXmls.length,
      totalBytes: fixture.totalBytes,
      jsParseMedianMs: median(jsParseRuns),
      jsParseP95Ms: percentile(jsParseRuns, 95),
      turboXmlMedianMs,
      readerMdMedianMs: median(readerRuns),
      editorRoundTripMs,
      editorBlockCount: blocks.length,
    },
    asts: lastAsts,
  };
}

export default function BenchmarkScreen() {
  const [status, setStatus] = useState("Running parse benchmarks...");
  const [timings, setTimings] = useState<FixtureTiming[]>([]);
  const [megaAsts, setMegaAsts] = useState<XmlElementNode[] | null>(null);
  const [mountTiming, setMountTiming] = useState<MountTiming | null>(null);
  const mountStartRef = useRef<number>(0);
  const profilerTotalsRef = useRef({ actual: 0, base: 0, recorded: false });

  const runBenchmarks = useCallback(async () => {
    setStatus("Running parse benchmarks...");
    setMegaAsts(null);
    setMountTiming(null);
    profilerTotalsRef.current = { actual: 0, base: 0, recorded: false };

    // Yield a frame so UI settles before timing
    await new Promise((r) => setTimeout(r, 100));

    const small = await benchmarkFixture(buildSmallPostFixture(), 11);
    const medium = await benchmarkFixture(buildMediumThreadFixture(), 7);
    const mega = await benchmarkFixture(buildMegathreadFixture(), 7);

    const results = [small.timing, medium.timing, mega.timing];
    setTimings(results);
    console.log(
      `EDGO_BASELINE_PARSE=${JSON.stringify({
        hermes: Boolean(
          (globalThis as { HermesInternal?: unknown }).HermesInternal,
        ),
        results,
      })}`,
    );

    setStatus("Mounting 81-doc megathread...");
    await new Promise((r) => setTimeout(r, 100));
    mountStartRef.current = nowMs();
    setMegaAsts(mega.asts);
  }, []);

  useEffect(() => {
    void runBenchmarks();
  }, [runBenchmarks]);

  useEffect(() => {
    if (!megaAsts || mountStartRef.current === 0) return;
    const rafId = requestAnimationFrame(() => {
      const mountToFirstFrameMs = Number(
        (nowMs() - mountStartRef.current).toFixed(2),
      );
      const summary: MountTiming = {
        docsRendered: megaAsts.length,
        profilerActualMs: Number(profilerTotalsRef.current.actual.toFixed(2)),
        profilerBaseMs: Number(profilerTotalsRef.current.base.toFixed(2)),
        mountToFirstFrameMs,
      };
      setMountTiming(summary);
      setStatus("Ready for scroll test");
      console.log(`EDGO_BASELINE_MOUNT=${JSON.stringify(summary)}`);
    });
    return () => cancelAnimationFrame(rafId);
  }, [megaAsts]);

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerStyle={{ padding: 16, gap: 12 }}
    >
      <View className="rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-neutral-800 dark:bg-neutral-900">
        <Text className="font-display-bold text-lg text-gray-900 dark:text-white">
          EdGo On-Device Baselines
        </Text>
        <Text className="mt-1 text-sm text-gray-600 dark:text-neutral-300">
          Status: {status}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => void runBenchmarks()}
          className="mt-3 self-start rounded-lg bg-[#70069e] px-4 py-2"
        >
          <Text className="font-display-medium text-white">Re-run</Text>
        </Pressable>

        {timings.map((t) => (
          <View
            key={t.id}
            className="mt-3 border-t border-gray-200 pt-2 dark:border-neutral-800"
          >
            <Text className="font-display-semibold text-sm text-gray-900 dark:text-white">
              {t.id} ({t.docs} docs, {t.totalBytes} B)
            </Text>
            <Text className="text-xs text-gray-600 dark:text-neutral-300">
              JS parse: {t.jsParseMedianMs} ms (p95 {t.jsParseP95Ms} ms) |
              turboxml: {t.turboXmlMedianMs ?? "n/a"} ms
            </Text>
            <Text className="text-xs text-gray-600 dark:text-neutral-300">
              Reader MD: {t.readerMdMedianMs} ms | Editor round-trip:{" "}
              {t.editorRoundTripMs} ms ({t.editorBlockCount} blocks)
            </Text>
          </View>
        ))}

        {mountTiming && (
          <View className="mt-3 border-t border-gray-200 pt-2 dark:border-neutral-800">
            <Text className="font-display-semibold text-sm text-gray-900 dark:text-white">
              Megathread Mount ({mountTiming.docsRendered} docs)
            </Text>
            <Text className="text-xs text-gray-600 dark:text-neutral-300">
              Profiler actual: {mountTiming.profilerActualMs} ms (base{" "}
              {mountTiming.profilerBaseMs} ms) | First frame:{" "}
              {mountTiming.mountToFirstFrameMs} ms
            </Text>
          </View>
        )}
      </View>

      {megaAsts && (
        <React.Profiler
          id="megathread-native"
          onRender={(_id, phase, actualDuration, baseDuration) => {
            if (phase === "mount" && !profilerTotalsRef.current.recorded) {
              profilerTotalsRef.current = {
                actual: actualDuration,
                base: baseDuration,
                recorded: true,
              };
            }
          }}
        >
          <View style={{ gap: 12 }}>
            {megaAsts.map((ast, idx) => (
              <View
                key={`mega-doc-${
                  // biome-ignore lint/suspicious/noArrayIndexKey: static synthetic benchmark fixture
                  idx
                }`}
                className="rounded-xl border border-gray-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-950"
              >
                <Text className="mb-1 text-xs font-semibold text-gray-500 dark:text-neutral-400">
                  {idx === 0 ? "Root Megathread Post" : `Comment #${idx}`}
                </Text>
                <MarkdownContent
                  node={ast}
                  context={{ courseId: 101, maxThreadNumber: 500 }}
                />
              </View>
            ))}
          </View>
        </React.Profiler>
      )}
    </ScrollView>
  );
}
