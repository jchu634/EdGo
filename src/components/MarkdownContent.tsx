import { useRouter } from "expo-router";
import {
  CheckCircleIcon,
  InfoIcon,
  WarningIcon,
  WarningOctagonIcon,
} from "phosphor-react-native";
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
  needsGfmFlavor,
  splitDocumentIntoReaderChunks,
  wrapContainerChildren,
} from "@/src/lib/document/readerChunks";
import {
  type CalloutIconKey,
  type EdCalloutType,
  getCalloutSpec,
} from "@/src/lib/document/registries";
import type {
  RenderXmlContext,
  XmlElementNode,
  XmlNode,
} from "@/src/lib/document/xmlAst";
import {
  edXmlNodeToReaderMarkdown,
  parseCodeFenceInfo,
  parseImageTitleAspectRatio,
  parseThreadRefUrl,
} from "@/src/lib/document/xmlToMarkdown";
import {
  getBlockquoteReaderMarkdownStyle,
  getCalloutReaderMarkdownStyle,
  getReaderMarkdownStyle,
  READER_MD4C_FLAGS,
} from "@/src/lib/markdownTheme";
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
};

const CALLOUT_ICONS: Record<CalloutIconKey, typeof InfoIcon> = {
  info: InfoIcon,
  warning: WarningIcon,
  "check-circle": CheckCircleIcon,
  "warning-octagon": WarningOctagonIcon,
};

export interface MarkdownContentProps {
  node: XmlNode;
  context?: RenderXmlContext;
  calloutType?: EdCalloutType;
  inBlockquote?: boolean;
}

function MarkdownSegment({
  node,
  context,
  calloutType,
  inBlockquote,
}: MarkdownContentProps) {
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

  const useGfm = useMemo(() => needsGfmFlavor(node), [node]);
  const markdownStyle = calloutType
    ? getCalloutReaderMarkdownStyle(isDark, calloutType)
    : inBlockquote
      ? getBlockquoteReaderMarkdownStyle(isDark)
      : getReaderMarkdownStyle(isDark);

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

function CalloutBlock({
  node,
  context,
}: {
  node: XmlElementNode;
  context?: RenderXmlContext;
}) {
  const spec = getCalloutSpec(node.attrs.type);
  const IconComponent = CALLOUT_ICONS[spec.icon];
  const innerNode = useMemo(
    () => wrapContainerChildren(node.children),
    [node.children],
  );

  return (
    <View
      className={`my-2 flex-row overflow-hidden rounded-lg ${spec.containerClass}`}
    >
      <View
        className={`items-center justify-center px-2 py-3 ${spec.edgeClass}`}
      >
        <IconComponent size={18} color="#ffffff" weight="bold" />
      </View>
      <View className="flex-1 p-3">
        <MarkdownContent
          node={innerNode}
          context={context}
          calloutType={spec.type}
        />
      </View>
    </View>
  );
}

const MemoizedCalloutBlock = memo(CalloutBlock);

function BlockquoteBlock({
  node,
  context,
}: {
  node: XmlElementNode;
  context?: RenderXmlContext;
}) {
  const innerNode = useMemo(
    () => wrapContainerChildren(node.children),
    [node.children],
  );

  return (
    <View className="my-2 ml-4 flex-row overflow-hidden rounded-l-sm rounded-r-2xl bg-slate-50/70 dark:bg-slate-800/50">
      <View className="w-1 shrink-0 bg-slate-300 dark:bg-slate-600" />
      <View className="flex-1 py-2 pr-3 pl-3">
        <MarkdownContent node={innerNode} context={context} inBlockquote />
      </View>
    </View>
  );
}

const MemoizedBlockquoteBlock = memo(BlockquoteBlock);

function MarkdownContent({
  node,
  context,
  calloutType,
  inBlockquote,
}: MarkdownContentProps) {
  const chunks = useMemo(() => splitDocumentIntoReaderChunks(node), [node]);

  if (chunks.length === 1 && chunks[0].kind === "markdown") {
    return (
      <MemoizedMarkdownSegment
        node={chunks[0].node}
        context={context}
        calloutType={calloutType}
        inBlockquote={inBlockquote}
      />
    );
  }

  return (
    <View>
      {chunks.map((chunk) => {
        if (chunk.kind === "spoiler") {
          return (
            <SpoilerText key={chunk.key}>
              <MarkdownContent
                node={wrapContainerChildren(chunk.node.children)}
                context={context}
                calloutType={calloutType}
                inBlockquote={inBlockquote}
              />
            </SpoilerText>
          );
        }
        if (chunk.kind === "callout") {
          return (
            <MemoizedCalloutBlock
              key={chunk.key}
              node={chunk.node}
              context={context}
            />
          );
        }
        if (chunk.kind === "blockquote") {
          return (
            <MemoizedBlockquoteBlock
              key={chunk.key}
              node={chunk.node}
              context={context}
            />
          );
        }
        if (chunk.kind === "indented") {
          return (
            <View key={chunk.key} className="ml-4">
              <MarkdownContent
                node={chunk.node}
                context={context}
                calloutType={calloutType}
                inBlockquote={inBlockquote}
              />
            </View>
          );
        }
        if (chunk.kind === "web-snippet") {
          return <WebSnippetComponent key={chunk.key} node={chunk.node} />;
        }
        if (chunk.kind === "file") {
          return <FileComponent key={chunk.key} node={chunk.node} />;
        }
        if (chunk.kind === "video") {
          return <VideoComponent key={chunk.key} node={chunk.node} />;
        }
        return (
          <MemoizedMarkdownSegment
            key={chunk.key}
            node={chunk.node}
            context={context}
            calloutType={calloutType}
            inBlockquote={inBlockquote}
          />
        );
      })}
    </View>
  );
}

export default memo(MarkdownContent);
