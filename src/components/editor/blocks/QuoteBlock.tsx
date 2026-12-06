import { XIcon } from "phosphor-react-native";
import { Pressable, Text, View } from "react-native";
import { EMPTY_ACTIVE_FORMATS } from "@/src/components/editor/types";
import type { EditorBlock } from "@/src/lib/document/editorBlocks";
import { MarkdownTextBlockInput } from "./MarkdownTextBlockInput";
import type { BlockRendererContext } from "./types";

type QuoteBlockData = Extract<EditorBlock, { kind: "quote" }>;

export function QuoteBlock({
  block,
  ctx,
}: {
  block: QuoteBlockData;
  ctx: BlockRendererContext;
}) {
  return (
    <View
      onLayout={() => ctx.onBlockLayout(block.id)}
      className="flex-row overflow-hidden rounded-l-sm rounded-r-2xl bg-slate-50/70 dark:bg-slate-800/50"
    >
      <View className="w-1 shrink-0 bg-slate-300 dark:bg-slate-600" />
      <View className="min-w-0 flex-1 py-2 pr-2 pl-3">
        <View className="mb-1 flex-row items-center justify-between">
          <Text className="font-display-semibold text-[11px] tracking-wide text-slate-500 uppercase dark:text-slate-400">
            Quote
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove quote"
            hitSlop={8}
            disabled={!ctx.editable}
            onPress={() => ctx.onUnwrapBlock(block.id)}
            className="rounded-md p-1 active:bg-slate-200 dark:active:bg-slate-700"
          >
            <XIcon size={15} color={ctx.removeIconColor} weight="bold" />
          </Pressable>
        </View>
        <MarkdownTextBlockInput
          blockId={block.id}
          value={block.markdown}
          placeholder="Quoted text..."
          placeholderTextColor={ctx.palette.muted}
          textColor={ctx.palette.blockquoteText}
          isDark={ctx.isDark}
          editable={ctx.editable}
          minHeight={28}
          registerInputRef={ctx.registerRawInputRef}
          onFocus={() =>
            ctx.onFocusBlock(block.id, {
              ...EMPTY_ACTIVE_FORMATS,
              quote: true,
            })
          }
          onSelectionChange={ctx.onSelectionChange}
          onChangeText={ctx.onChangeTextBlock}
        />
      </View>
    </View>
  );
}
