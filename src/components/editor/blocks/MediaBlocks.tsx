import { PencilSimpleIcon, XIcon } from "phosphor-react-native";
import { useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import ContentImage from "@/src/components/ContentImage";
import { LatexPreview } from "@/src/components/editor/LatexPreview";
import FileComponent from "@/src/components/FileComponent";
import VideoComponent from "@/src/components/VideoComponent";
import WebSnippetComponent from "@/src/components/WebSnippetComponent";
import type { EditorBlock } from "@/src/lib/document/editorBlocks";
import {
  findFirstElement,
  type XmlElementNode,
} from "@/src/lib/document/xmlAst";
import { parseXml } from "@/src/lib/document/xmlParser";
import type { BlockRendererContext } from "./types";

type MathBlockData = Extract<EditorBlock, { kind: "math" }>;
type VideoBlockData = Extract<EditorBlock, { kind: "video" }>;
type ImageBlockData = Extract<EditorBlock, { kind: "image" }>;
type PassthroughBlockData = Extract<EditorBlock, { kind: "passthrough" }>;

function PreservedAttachmentPreview({ rawXml }: { rawXml: string }) {
  const ast = useMemo(() => parseXml(rawXml), [rawXml]);
  const mediaNode = useMemo(() => {
    if (!ast) return null;
    if (ast.tag === "document") {
      return (
        ast.children.find((c): c is XmlElementNode => c.type === "element") ??
        null
      );
    }
    return ast;
  }, [ast]);

  if (!mediaNode) {
    return (
      <Text className="font-display text-xs text-gray-600 dark:text-neutral-300">
        Preserved attachment
      </Text>
    );
  }

  const imgNode = findFirstElement(mediaNode, "image");
  if (imgNode?.attrs.src) {
    const w = Number(imgNode.attrs.width);
    const h = Number(imgNode.attrs.height);
    const ratio =
      Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0 ? w / h : 1;
    return <ContentImage uri={imgNode.attrs.src} aspectRatio={ratio} />;
  }

  const fileNode = findFirstElement(mediaNode, "file");
  if (fileNode) {
    return <FileComponent node={fileNode} />;
  }

  const videoNode = findFirstElement(mediaNode, "video");
  if (videoNode) {
    return <VideoComponent node={videoNode} />;
  }

  const webSnippetNode = findFirstElement(mediaNode, "web-snippet");
  if (webSnippetNode) {
    return <WebSnippetComponent node={webSnippetNode} />;
  }

  return (
    <Text className="font-display text-xs text-gray-600 dark:text-neutral-300">
      Preserved {mediaNode.tag} attachment
    </Text>
  );
}

export function MathBlock({
  block,
  ctx,
}: {
  block: MathBlockData;
  ctx: BlockRendererContext;
}) {
  return (
    <Pressable
      disabled={!ctx.editable}
      onPress={() => ctx.onEditMath(block.id, block.latex)}
      className="flex-row items-center justify-between rounded-xl border border-purple-200 bg-purple-50/60 px-3 py-2.5 dark:border-purple-900 dark:bg-purple-950/30"
    >
      <View className="flex-1 pr-2">
        <LatexPreview
          latex={block.latex}
          markdownStyle={ctx.readerMarkdownStyle}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Remove equation"
        hitSlop={8}
        disabled={!ctx.editable}
        onPress={() => ctx.onRemoveBlock(block.id)}
        className="rounded-md p-1 active:bg-purple-200/70 dark:active:bg-purple-900/50"
      >
        <XIcon size={15} color={ctx.removeIconColor} weight="bold" />
      </Pressable>
    </Pressable>
  );
}

export function VideoBlock({
  block,
  ctx,
}: {
  block: VideoBlockData;
  ctx: BlockRendererContext;
}) {
  return (
    <View className="rounded-xl border border-gray-200 bg-gray-50 p-2.5 dark:border-neutral-800 dark:bg-neutral-950">
      <View className="mb-1.5 flex-row items-center justify-between">
        <Text className="font-display-semibold text-[11px] tracking-wide text-gray-500 uppercase dark:text-neutral-400">
          Video
        </Text>
        <View className="flex-row items-center gap-x-2">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit video"
            hitSlop={4}
            disabled={!ctx.editable}
            onPress={() => ctx.onEditVideo(block.id, block.src)}
            className="flex-row items-center gap-x-1 rounded-lg bg-[#70069f] px-2.5 py-1 active:bg-purple-900"
          >
            <Text className="text-xs font-semibold text-white">Edit</Text>
            <PencilSimpleIcon size={12} color="white" weight="bold" />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove video"
            hitSlop={8}
            disabled={!ctx.editable}
            onPress={() => ctx.onRemoveBlock(block.id)}
            className="rounded-md p-1 active:bg-gray-200 dark:active:bg-neutral-800"
          >
            <XIcon size={15} color={ctx.removeIconColor} weight="bold" />
          </Pressable>
        </View>
      </View>
      <VideoComponent
        node={{
          type: "element",
          tag: "video",
          attrs: {
            src: block.src,
            ...(block.width ? { width: block.width } : {}),
            ...(block.height ? { height: block.height } : {}),
          },
          children: [],
          selfClosing: true,
        }}
      />
    </View>
  );
}

export function ImageBlock({
  block,
  ctx,
}: {
  block: ImageBlockData;
  ctx: BlockRendererContext;
}) {
  const w = Number(block.width);
  const h = Number(block.height);
  const ratio =
    Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0 ? w / h : 1;

  return (
    <View className="rounded-xl border border-gray-200 bg-gray-50 p-2.5 dark:border-neutral-800 dark:bg-neutral-950">
      <View className="mb-1 flex-row items-center justify-between">
        <Text className="font-display-semibold text-[11px] tracking-wide text-gray-500 uppercase dark:text-neutral-400">
          Image
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Remove image"
          hitSlop={8}
          disabled={!ctx.editable}
          onPress={() => ctx.onRemoveBlock(block.id)}
          className="rounded-md p-1 active:bg-gray-200 dark:active:bg-neutral-800"
        >
          <XIcon size={15} color={ctx.removeIconColor} weight="bold" />
        </Pressable>
      </View>
      <ContentImage uri={block.src} aspectRatio={ratio} />
    </View>
  );
}

export function PassthroughBlock({
  block,
  ctx,
}: {
  block: PassthroughBlockData;
  ctx: BlockRendererContext;
}) {
  return (
    <View className="rounded-xl border border-gray-200 bg-gray-50 p-2.5 dark:border-neutral-800 dark:bg-neutral-950">
      <View className="mb-1 flex-row items-center justify-between">
        <Text className="font-display-semibold text-[11px] tracking-wide text-gray-500 uppercase dark:text-neutral-400">
          Attachment
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Remove attachment"
          hitSlop={8}
          disabled={!ctx.editable}
          onPress={() => ctx.onRemoveBlock(block.id)}
          className="rounded-md p-1 active:bg-gray-200 dark:active:bg-neutral-800"
        >
          <XIcon size={15} color={ctx.removeIconColor} weight="bold" />
        </Pressable>
      </View>
      <PreservedAttachmentPreview rawXml={block.rawXml} />
    </View>
  );
}
