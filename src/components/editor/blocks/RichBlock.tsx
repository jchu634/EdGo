import { EMPTY_ACTIVE_FORMATS } from "@/src/components/editor/types";
import type { EditorBlock } from "@/src/lib/document/editorBlocks";
import { MarkdownTextBlockInput } from "./MarkdownTextBlockInput";
import type { BlockRendererContext } from "./types";

type RichBlockData = Extract<EditorBlock, { kind: "rich" }>;

export function RichBlock({
  block,
  index,
  isOnlyBlock,
  ctx,
}: {
  block: RichBlockData;
  index: number;
  isOnlyBlock: boolean;
  ctx: BlockRendererContext;
}) {
  return (
    <MarkdownTextBlockInput
      blockId={block.id}
      value={block.markdown}
      placeholder={index === 0 ? ctx.placeholder : ""}
      placeholderTextColor={ctx.palette.muted}
      textColor={ctx.palette.text}
      isDark={ctx.isDark}
      editable={ctx.editable}
      autoFocus={ctx.autoFocus && index === 0}
      minHeight={isOnlyBlock ? Math.max(120, ctx.minHeight - 24) : 32}
      paddingVertical={2}
      registerInputRef={ctx.registerRawInputRef}
      onLayout={() => ctx.onBlockLayout(block.id)}
      onFocus={() => ctx.onFocusBlock(block.id, EMPTY_ACTIVE_FORMATS)}
      onSelectionChange={ctx.onSelectionChange}
      onChangeText={ctx.onChangeTextBlock}
    />
  );
}
