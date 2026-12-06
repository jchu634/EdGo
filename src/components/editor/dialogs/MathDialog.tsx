import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { MarkdownStyle } from "react-native-enriched-markdown";
import { Dialog, DialogButton } from "@/src/components/Dialog";
import { LatexPreview } from "@/src/components/editor/LatexPreview";
import type { MathModalState } from "@/src/lib/editorReducer";

const QUICK_MATH_SNIPPETS: { label: string; insert: string }[] = [
  { label: "a/b", insert: "\\frac{}{}" },
  { label: "x²", insert: "^2" },
  { label: "xᵢ", insert: "_{i}" },
  { label: "√", insert: "\\sqrt{}" },
  { label: "∑", insert: "\\sum_{i=1}^{n} " },
  { label: "∫", insert: "\\int_{a}^{b} " },
  { label: "α", insert: "\\alpha" },
  { label: "β", insert: "\\beta" },
  { label: "≤", insert: "\\le " },
  { label: "≥", insert: "\\ge " },
  { label: "≠", insert: "\\neq " },
];

export interface MathDialogProps {
  modal: MathModalState;
  mutedColor: string;
  markdownStyle: MarkdownStyle;
  onChangeLatex: (latex: string) => void;
  onSave: () => void;
  onClose: () => void;
}

export function MathDialog({
  modal,
  mutedColor,
  markdownStyle,
  onChangeLatex,
  onSave,
  onClose,
}: MathDialogProps) {
  return (
    <Dialog
      visible
      onClose={onClose}
      title={
        modal.editMathBlockId ? "Edit LaTeX Equation" : "Insert LaTeX Equation"
      }
      closeLabel="Close equation dialog"
      footer={
        <View className="flex-row items-center justify-end gap-x-2">
          <DialogButton label="Cancel" variant="secondary" onPress={onClose} />
          <DialogButton
            label={modal.editMathBlockId ? "Update" : "Insert"}
            variant="primary"
            onPress={onSave}
          />
        </View>
      }
    >
      <View className="gap-y-3">
        <View className="min-h-16 items-center justify-center rounded-xl border border-purple-200 bg-purple-50/60 px-3 py-3 dark:border-purple-900 dark:bg-purple-950/30">
          <LatexPreview
            latex={modal.latex}
            markdownStyle={markdownStyle}
            showHint
            fullWidth
          />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          contentContainerStyle={{ gap: 6 }}
        >
          {QUICK_MATH_SNIPPETS.map((chip) => (
            <Pressable
              key={chip.label}
              onPress={() => onChangeLatex(`${modal.latex}${chip.insert}`)}
              className="rounded-lg border border-neutral-300 bg-neutral-50 px-2.5 py-1 active:bg-purple-100 dark:border-neutral-700 dark:bg-neutral-800 dark:active:bg-purple-950"
            >
              <Text className="font-mono text-xs text-neutral-800 dark:text-slate-200">
                {chip.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <TextInput
          value={modal.latex}
          onChangeText={onChangeLatex}
          placeholder="e.g. x^2 + y^2 = r^2"
          placeholderTextColor={mutedColor}
          autoCapitalize="none"
          autoCorrect={false}
          multiline
          autoFocus
          className="font-mono min-h-16 rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
          textAlignVertical="top"
        />
      </View>
    </Dialog>
  );
}
