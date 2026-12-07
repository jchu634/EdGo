import {
  CheckCircleIcon,
  InfoIcon,
  WarningIcon,
  WarningOctagonIcon,
  XIcon,
} from "phosphor-react-native";
import { Pressable, Text, View } from "react-native";
import { EMPTY_ACTIVE_FORMATS } from "@/src/components/editor/types";
import {
  InlineDropdownMenu,
  type InlineDropdownOption,
} from "@/src/components/InlineDropdown";
import type { EditorBlock } from "@/src/lib/document/editorBlocks";
import {
  CALLOUT_LABELS,
  CALLOUT_REGISTRY,
  CALLOUT_TYPES,
  type CalloutIconKey,
  type EdCalloutType,
  getCalloutSpec,
} from "@/src/lib/document/registries";
import { MarkdownTextBlockInput } from "./MarkdownTextBlockInput";
import type { BlockRendererContext } from "./types";

type CalloutBlockData = Extract<EditorBlock, { kind: "callout" }>;

const CALLOUT_ICONS: Record<CalloutIconKey, typeof InfoIcon> = {
  info: InfoIcon,
  warning: WarningIcon,
  "check-circle": CheckCircleIcon,
  "warning-octagon": WarningOctagonIcon,
};

const CALLOUT_DROPDOWN_OPTIONS: InlineDropdownOption<EdCalloutType>[] =
  CALLOUT_TYPES.map((type) => {
    const spec = CALLOUT_REGISTRY[type];
    const IconComp = CALLOUT_ICONS[spec.icon];
    return {
      value: type,
      label: spec.label,
      icon: () => <IconComp size={15} color={spec.accentColor} weight="bold" />,
    };
  });

export function CalloutBlock({
  block,
  ctx,
}: {
  block: CalloutBlockData;
  ctx: BlockRendererContext;
}) {
  const spec = getCalloutSpec(block.calloutType);
  const CalloutIcon = CALLOUT_ICONS[spec.icon];
  const isDropdownOpen = ctx.openCalloutDropdownId === block.id;

  return (
    <View
      onLayout={() => ctx.onBlockLayout(block.id)}
      className={`flex-row overflow-hidden rounded-lg ${spec.containerClass}`}
    >
      <View
        className={`items-center justify-center px-2 py-3 ${spec.edgeClass}`}
      >
        <CalloutIcon size={18} color="#ffffff" weight="bold" />
      </View>
      <View className="min-w-0 flex-1 p-2.5">
        <View className="mb-1.5 flex-row items-center justify-between">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Callout type ${CALLOUT_LABELS[block.calloutType]}`}
            accessibilityState={{
              expanded: isDropdownOpen,
              disabled: !ctx.editable,
            }}
            disabled={!ctx.editable}
            onPress={() => ctx.onToggleCalloutDropdown(block.id)}
            className={`rounded-full px-2.5 py-0.5 ${spec.badgeClass}`}
          >
            <Text className="font-display-semibold text-[11px] text-white uppercase">
              {CALLOUT_LABELS[block.calloutType]} {isDropdownOpen ? "▴" : "▾"}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove callout"
            hitSlop={8}
            disabled={!ctx.editable}
            onPress={() => ctx.onUnwrapBlock(block.id)}
            className="rounded-md p-1 active:bg-black/10 dark:active:bg-white/10"
          >
            <XIcon size={15} color={ctx.removeIconColor} weight="bold" />
          </Pressable>
        </View>

        {isDropdownOpen && (
          <View className="mb-2">
            <InlineDropdownMenu
              options={CALLOUT_DROPDOWN_OPTIONS}
              selectedValue={block.calloutType}
              disabled={!ctx.editable}
              onSelect={(nextType) =>
                ctx.onChangeCalloutType(block.id, nextType)
              }
            />
          </View>
        )}

        <MarkdownTextBlockInput
          blockId={block.id}
          value={block.markdown}
          placeholder="Callout message..."
          placeholderTextColor={ctx.palette.muted}
          textColor={ctx.palette.text}
          isDark={ctx.isDark}
          editable={ctx.editable}
          minHeight={28}
          registerInputRef={ctx.registerRawInputRef}
          onFocus={() =>
            ctx.onFocusBlock(block.id, {
              ...EMPTY_ACTIVE_FORMATS,
              callout: true,
              calloutType: block.calloutType,
            })
          }
          onSelectionChange={ctx.onSelectionChange}
          onChangeText={ctx.onChangeTextBlock}
        />
      </View>
    </View>
  );
}
