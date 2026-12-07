import type React from "react";
import type { TextInput } from "react-native";
import type { MarkdownStyle } from "react-native-enriched-markdown";
import type { ActiveFormats } from "@/src/components/editor/types";
import type { EdCalloutType } from "@/src/lib/document/registries";
import type { TextSelectionRange } from "@/src/lib/editorReducer";
import type { MarkdownPalette } from "@/src/lib/markdownTheme";
import type { WebSnippetFiles } from "@/src/lib/webSnippetSandbox";

export interface BlockRendererContext {
  courseId?: number;
  editable: boolean;
  autoFocus: boolean;
  placeholder: string;
  minHeight: number;
  isDark: boolean;
  removeIconColor: string;
  palette: MarkdownPalette;
  readerMarkdownStyle: MarkdownStyle;
  openCalloutDropdownId: string | null;
  registerRawInputRef: (
    blockId: string,
    inst: React.ComponentRef<typeof TextInput> | null,
  ) => void;
  registerCodeInputRef: (
    blockId: string,
    inst: React.ComponentRef<typeof TextInput> | null,
  ) => void;
  onBlockLayout: (blockId: string) => void;
  onFocusBlock: (blockId: string, formats: ActiveFormats) => void;
  onSelectionChange: (blockId: string, selection: TextSelectionRange) => void;
  onChangeTextBlock: (blockId: string, markdown: string) => void;
  onChangeCodeBlock: (
    blockId: string,
    patch: Partial<{
      code: string;
      runnable: boolean;
      lineNumbers: boolean;
    }>,
    forceCheckpoint?: boolean,
  ) => void;
  onChangeWebSnippet: (blockId: string, files: WebSnippetFiles) => void;
  onChangeCalloutType: (blockId: string, calloutType: EdCalloutType) => void;
  onToggleCalloutDropdown: (blockId: string) => void;
  onUnwrapBlock: (blockId: string) => void;
  onRemoveBlock: (blockId: string) => void;
  onOpenLanguagePicker: (blockId: string, currentLang: string) => void;
  onEditMath: (blockId: string, latex: string) => void;
  onEditVideo: (blockId: string, src: string) => void;
}
