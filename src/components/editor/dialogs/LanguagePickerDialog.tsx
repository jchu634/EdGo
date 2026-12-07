import { CheckIcon } from "phosphor-react-native";
import { useMemo } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";
import { Dialog } from "@/src/components/Dialog";
import { CODE_LANGUAGE_OPTIONS } from "@/src/lib/document/registries";
import type { LangModalState } from "@/src/lib/editorReducer";

export interface LanguagePickerDialogProps {
  modal: LangModalState;
  isDark: boolean;
  mutedColor: string;
  onChangeQuery: (query: string) => void;
  onSelectLanguage: (blockId: string, langCode: string) => void;
  onClose: () => void;
}

export function LanguagePickerDialog({
  modal,
  isDark,
  mutedColor,
  onChangeQuery,
  onSelectLanguage,
  onClose,
}: LanguagePickerDialogProps) {
  const filteredLanguages = useMemo(() => {
    const q = modal.query.trim().toLowerCase();
    if (!q) return CODE_LANGUAGE_OPTIONS;
    return CODE_LANGUAGE_OPTIONS.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.code.toLowerCase().includes(q),
    );
  }, [modal.query]);

  const currentLang = modal.currentLang || "txt";

  return (
    <Dialog
      visible
      onClose={onClose}
      title="Code Language"
      closeLabel="Close language picker"
      size="sm"
      cardClassName="max-h-[70%]"
    >
      <TextInput
        value={modal.query}
        onChangeText={onChangeQuery}
        placeholder="Search languages..."
        placeholderTextColor={mutedColor}
        autoCapitalize="none"
        autoCorrect={false}
        className="font-display mb-2.5 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
      />

      <FlatList
        data={filteredLanguages}
        keyExtractor={(opt) => opt.code}
        showsVerticalScrollIndicator
        keyboardShouldPersistTaps="handled"
        renderItem={({ item: opt }) => {
          const selected = currentLang === opt.code;
          return (
            <Pressable
              onPress={() => onSelectLanguage(modal.blockId, opt.code)}
              className={`flex-row items-center justify-between rounded-xl px-3 py-2.5 ${
                selected
                  ? "bg-purple-50 dark:bg-purple-950/60"
                  : "active:bg-neutral-100 dark:active:bg-neutral-800"
              }`}
            >
              <View className="flex-row items-center gap-x-2">
                <Text
                  className={`font-display-semibold text-sm ${
                    selected
                      ? "text-[#70069e] dark:text-purple-300"
                      : "text-neutral-900 dark:text-slate-100"
                  }`}
                >
                  {opt.label}
                </Text>
                <Text className="font-mono text-xs text-neutral-400 dark:text-neutral-500">
                  {opt.code}
                </Text>
              </View>
              {selected && (
                <CheckIcon
                  size={16}
                  color={isDark ? "#c084fc" : "#70069e"}
                  weight="bold"
                />
              )}
            </Pressable>
          );
        }}
      />
    </Dialog>
  );
}
