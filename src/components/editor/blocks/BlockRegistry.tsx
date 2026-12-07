import type React from "react";
import { View } from "react-native";
import CodeEditorBlock from "@/src/components/CodeEditorBlock";
import { EMPTY_ACTIVE_FORMATS } from "@/src/components/editor/types";
import WebSnippetEditor from "@/src/components/editor/WebSnippetEditor";
import type { EditorBlock } from "@/src/lib/document/editorBlocks";
import { normalizeCodeLanguage } from "@/src/lib/document/registries";
import { CalloutBlock } from "./CalloutBlock";
import {
  ImageBlock,
  MathBlock,
  PassthroughBlock,
  VideoBlock,
} from "./MediaBlocks";
import { QuoteBlock } from "./QuoteBlock";
import { RichBlock } from "./RichBlock";
import type { BlockRendererContext } from "./types";

type BlockKind = EditorBlock["kind"];

type BlockRenderer<K extends BlockKind> = (props: {
  block: Extract<EditorBlock, { kind: K }>;
  index: number;
  isOnlyBlock: boolean;
  ctx: BlockRendererContext;
}) => React.ReactNode;

export const BLOCK_RENDERERS: { [K in BlockKind]: BlockRenderer<K> } = {
  rich: ({ block, index, isOnlyBlock, ctx }) => (
    <RichBlock
      block={block}
      index={index}
      isOnlyBlock={isOnlyBlock}
      ctx={ctx}
    />
  ),
  quote: ({ block, ctx }) => <QuoteBlock block={block} ctx={ctx} />,
  callout: ({ block, ctx }) => <CalloutBlock block={block} ctx={ctx} />,
  codeblock: ({ block, ctx }) => (
    <View onLayout={() => ctx.onBlockLayout(block.id)}>
      <CodeEditorBlock
        inputRef={(inst) => ctx.registerCodeInputRef(block.id, inst)}
        initialCode={block.code}
        language={block.language}
        runnable={block.runnable}
        lineNumbers={block.lineNumbers}
        courseId={ctx.courseId}
        editable={ctx.editable}
        onPressLanguage={() =>
          ctx.onOpenLanguagePicker(
            block.id,
            normalizeCodeLanguage(block.language),
          )
        }
        onToggleRunnable={(runnable) =>
          ctx.onChangeCodeBlock(block.id, { runnable }, true)
        }
        onToggleLineNumbers={(lineNumbers) =>
          ctx.onChangeCodeBlock(block.id, { lineNumbers }, true)
        }
        onRemove={() => ctx.onRemoveBlock(block.id)}
        onFocus={() =>
          ctx.onFocusBlock(block.id, {
            ...EMPTY_ACTIVE_FORMATS,
            codeblock: true,
          })
        }
        onChangeCode={(code) => ctx.onChangeCodeBlock(block.id, { code })}
      />
    </View>
  ),
  websnippet: ({ block, ctx }) => (
    <View onLayout={() => ctx.onBlockLayout(block.id)}>
      <WebSnippetEditor
        inputRef={(inst) => ctx.registerCodeInputRef(block.id, inst)}
        html={block.html}
        css={block.css}
        js={block.js}
        editable={ctx.editable}
        onRemove={() => ctx.onRemoveBlock(block.id)}
        onFocus={() =>
          ctx.onFocusBlock(block.id, {
            ...EMPTY_ACTIVE_FORMATS,
            websnippet: true,
          })
        }
        onChangeFiles={(files) => ctx.onChangeWebSnippet(block.id, files)}
      />
    </View>
  ),
  math: ({ block, ctx }) => <MathBlock block={block} ctx={ctx} />,
  video: ({ block, ctx }) => <VideoBlock block={block} ctx={ctx} />,
  image: ({ block, ctx }) => <ImageBlock block={block} ctx={ctx} />,
  passthrough: ({ block, ctx }) => <PassthroughBlock block={block} ctx={ctx} />,
};

export function renderEditorBlock(
  block: EditorBlock,
  index: number,
  isOnlyBlock: boolean,
  ctx: BlockRendererContext,
): React.ReactNode {
  const renderer = BLOCK_RENDERERS[block.kind] as BlockRenderer<
    typeof block.kind
  >;
  return (
    <View key={block.id}>{renderer({ block, index, isOnlyBlock, ctx })}</View>
  );
}
