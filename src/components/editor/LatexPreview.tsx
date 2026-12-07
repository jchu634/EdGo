import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import {
  EnrichedMarkdownText,
  type LatexErrorEvent,
  type MarkdownStyle,
} from "react-native-enriched-markdown";
import { isLikelyBrokenLatex } from "@/src/lib/document/editorBlocks";
import { formatLatexForMarkdown } from "@/src/lib/document/xmlToMarkdown";
import { READER_MD4C_FLAGS } from "@/src/lib/markdownTheme";

// Cache LaTeX expressions that RaTeX failed to parse so returning to a broken
// expression never flashes EnrichedMarkdownText's `$$...$$` fallback text
// (Android's EnrichedMarkdown deduplicates reportedLatexErrors per view).
const failedLatexCache = new Map<string, string>();
const MAX_FAILED_LATEX_CACHE = 200;

function recordFailedLatex(source: string, message?: string) {
  if (failedLatexCache.size >= MAX_FAILED_LATEX_CACHE) {
    const oldest = failedLatexCache.keys().next().value;
    if (oldest !== undefined) failedLatexCache.delete(oldest);
  }
  failedLatexCache.set(source, message || "Invalid LaTeX syntax");
}

export interface LatexPreviewProps {
  latex: string;
  markdownStyle: MarkdownStyle;
  showHint?: boolean;
  fullWidth?: boolean;
}

export function LatexPreview({
  latex,
  markdownStyle,
  showHint = false,
  fullWidth = false,
}: LatexPreviewProps) {
  const cleaned = useMemo(() => formatLatexForMarkdown(latex), [latex]);
  const [failedEntry, setFailedEntry] = useState<{
    source: string;
    message?: string;
  } | null>(null);

  const handleLatexError = useCallback((event: LatexErrorEvent) => {
    const src = event.source.trim();
    if (!src) return;
    recordFailedLatex(src, event.message);
    setFailedEntry({ source: src, message: event.message });
  }, []);

  if (!cleaned) {
    return (
      <Text className="font-display text-xs text-gray-400 italic dark:text-neutral-500">
        Live equation preview will appear here
      </Text>
    );
  }

  const isBroken =
    isLikelyBrokenLatex(cleaned) ||
    failedLatexCache.has(cleaned) ||
    failedEntry?.source === cleaned;

  if (isBroken) {
    return (
      <View className="w-full items-center gap-y-1">
        <Text className="font-mono text-sm text-amber-800 dark:text-amber-200">
          {cleaned}
        </Text>
        {showHint && (
          <Text className="font-display text-[11px] text-amber-700/80 dark:text-amber-300/80">
            Incomplete or invalid LaTeX syntax
          </Text>
        )}
      </View>
    );
  }

  return (
    <EnrichedMarkdownText
      markdown={`$$${cleaned}$$`}
      flavor="github"
      markdownStyle={markdownStyle}
      md4cFlags={READER_MD4C_FLAGS}
      containerStyle={fullWidth ? { width: "100%" } : undefined}
      onLatexError={handleLatexError}
      selectable={false}
    />
  );
}
