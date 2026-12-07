import type React from "react";
import { TextInput, type TextStyle } from "react-native";
import type { TextSelectionRange } from "@/src/lib/editorReducer";
import { ED_FONTS } from "@/src/lib/markdownTheme";

export interface MarkdownTextBlockInputProps {
  blockId: string;
  value: string;
  placeholder: string;
  placeholderTextColor: string;
  textColor: string;
  isDark: boolean;
  editable: boolean;
  autoFocus?: boolean;
  minHeight: number;
  paddingVertical?: number;
  registerInputRef: (
    blockId: string,
    inst: React.ComponentRef<typeof TextInput> | null,
  ) => void;
  onLayout?: () => void;
  onFocus: () => void;
  onSelectionChange: (blockId: string, selection: TextSelectionRange) => void;
  onChangeText: (blockId: string, markdown: string) => void;
}

export function MarkdownTextBlockInput({
  blockId,
  value,
  placeholder,
  placeholderTextColor,
  textColor,
  isDark,
  editable,
  autoFocus = false,
  minHeight,
  paddingVertical,
  registerInputRef,
  onLayout,
  onFocus,
  onSelectionChange,
  onChangeText,
}: MarkdownTextBlockInputProps) {
  const style: TextStyle = {
    fontFamily: ED_FONTS.mono,
    fontSize: 13.5,
    lineHeight: 20,
    color: textColor,
    minHeight,
    ...(paddingVertical !== undefined ? { paddingVertical } : {}),
  };

  return (
    <TextInput
      ref={(inst) => registerInputRef(blockId, inst)}
      value={value}
      placeholder={placeholder}
      placeholderTextColor={placeholderTextColor}
      editable={editable}
      autoFocus={autoFocus}
      scrollEnabled={false}
      multiline
      cursorColor={isDark ? "#c084fc" : "#70069e"}
      selectionColor={isDark ? "rgba(192,132,252,0.3)" : "rgba(112,6,158,0.2)"}
      style={style}
      textAlignVertical="top"
      onLayout={onLayout}
      onFocus={onFocus}
      onSelectionChange={(e) =>
        onSelectionChange(blockId, e.nativeEvent.selection)
      }
      onChangeText={(md) => onChangeText(blockId, md)}
    />
  );
}
