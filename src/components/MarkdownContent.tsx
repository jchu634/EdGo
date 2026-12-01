import { useRouter } from "expo-router";
import { memo, useCallback, useMemo } from "react";
import { View } from "react-native";
import {
  EnrichedMarkdownText,
  type LatexErrorEvent,
  type LinkLongPressEvent,
  type LinkPressEvent,
  type MarkdownRenderers,
} from "react-native-enriched-markdown";
import { useUniwind } from "uniwind";
import CodeBlock from "@/src/components/CodeBlock";
import ContentImage from "@/src/components/ContentImage";
import FileComponent from "@/src/components/FileComponent";
import SpoilerText from "@/src/components/SpoilerText";
import VideoComponent from "@/src/components/VideoComponent";
import WebSnippetComponent from "@/src/components/WebSnippetComponent";
import {
  getReaderMarkdownStyle,
  READER_MD4C_FLAGS,
} from "@/src/lib/markdownTheme";
import {
  edXmlNodeToReaderMarkdown,
  needsGfmFlavor,
  parseCodeFenceInfo,
  parseImageTitleAspectRatio,
  parseThreadRefUrl,
  parseVideoTitleDimensions,
  splitDocumentAroundSpoilers,
} from "@/src/lib/readerMarkdown";
import type { RenderXmlContext, XmlNode } from "@/src/lib/renderXML";
import { useLinkTextContext } from "@/src/providers/modalProvider";

// Stable module-level renderers so EnrichedMarkdownText never re-renders
// unchanged native block slots across parent updates.
export const READER_BLOCK_RENDERERS: MarkdownRenderers = {
  code: ({ code, language }) => {
    const info = parseCodeFenceInfo(language);
    return (
      <CodeBlock
        code={code}
        lang={info.lang}
        lineNumbers={info.lineNumbers}
        runnable={info.runnable}
      />
    );
  },
  image: ({ url, title }) => {
    const aspectRatio = parseImageTitleAspectRatio(title);
    return <ContentImage uri={url} aspectRatio={aspectRatio} />;
  },
  link: ({ url, label, title }) => {
    if (title === "ed-file") {
      return (
        <FileComponent
          node={{
            type: "element",
            tag: "file",
            attrs: { url, filename: label },
            children: [],
            selfClosing: true,
          }}
        />
      );
    }
    if (title.startsWith("ed-video")) {
      const dims = parseVideoTitleDimensions(title);
      return (
        <VideoComponent
          node={{
            type: "element",
            tag: "video",
            attrs: { src: url, ...dims },
            children: [],
            selfClosing: true,
          }}
        />
      );
    }
    if (title === "ed-web-snippet") {
      return <WebSnippetComponent />;
    }
    return undefined;
  },
};

export interface MarkdownContentProps {
  node: XmlNode;
  context?: RenderXmlContext;
}

function MarkdownSegment({ node, context }: MarkdownContentProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const router = useRouter();
  const { openLink, showMenu } = useLinkTextContext();

  const courseId = context?.courseId;
  const maxThreadNumber = context?.maxThreadNumber;

  const markdown = useMemo(
    () => edXmlNodeToReaderMarkdown(node, { courseId, maxThreadNumber }),
    [node, courseId, maxThreadNumber],
  );

  const useGfm = useMemo(() => needsGfmFlavor(markdown), [markdown]);
  const markdownStyle = getReaderMarkdownStyle(isDark);

  const handleLinkPress = useCallback(
    ({ url }: LinkPressEvent) => {
      const threadRef = parseThreadRefUrl(url);
      if (threadRef) {
        router.push(`/courses/${threadRef.courseId}/${threadRef.threadNumber}`);
        return;
      }
      openLink(url);
    },
    [openLink, router],
  );

  const handleLinkLongPress = useCallback(
    ({ url }: LinkLongPressEvent) => {
      if (parseThreadRefUrl(url)) return;
      showMenu(url);
    },
    [showMenu],
  );

  const handleLatexError = useCallback((e: LatexErrorEvent) => {
    if (__DEV__) {
      console.warn("LaTeX render error:", e.source, e.message);
    }
  }, []);

  if (!markdown.trim()) {
    return null;
  }

  return (
    <EnrichedMarkdownText
      markdown={markdown}
      flavor={useGfm ? "github" : "commonmark"}
      markdownStyle={markdownStyle}
      md4cFlags={READER_MD4C_FLAGS}
      renderers={useGfm ? READER_BLOCK_RENDERERS : undefined}
      onLinkPress={handleLinkPress}
      onLinkLongPress={handleLinkLongPress}
      onLatexError={handleLatexError}
      spoilerOverlay="solid"
      selectable
    />
  );
}

const MemoizedMarkdownSegment = memo(MarkdownSegment);

function MarkdownContent({ node, context }: MarkdownContentProps) {
  const chunks = useMemo(() => splitDocumentAroundSpoilers(node), [node]);

  if (chunks.length === 1 && chunks[0].kind === "markdown") {
    return <MemoizedMarkdownSegment node={chunks[0].node} context={context} />;
  }

  return (
    <View>
      {chunks.map((chunk) =>
        chunk.kind === "spoiler" ? (
          <SpoilerText key={chunk.key}>
            <MarkdownContent
              node={{
                type: "document",
                tag: "document",
                attrs: {},
                children: chunk.node.children,
                selfClosing: false,
              }}
              context={context}
            />
          </SpoilerText>
        ) : (
          <MemoizedMarkdownSegment
            key={chunk.key}
            node={chunk.node}
            context={context}
          />
        ),
      )}
    </View>
  );
}

export default memo(MarkdownContent);
