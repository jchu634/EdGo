import { TrashIcon } from "phosphor-react-native";
import { Text, TextInput, View } from "react-native";
import { Dialog, DialogButton } from "@/src/components/Dialog";
import type { LinkModalState } from "@/src/lib/editorReducer";

export interface LinkDialogProps {
  modal: LinkModalState;
  mutedColor: string;
  onChangeText: (text: string) => void;
  onChangeHref: (href: string) => void;
  onSave: () => void;
  onClose: () => void;
}

export function LinkDialog({
  modal,
  mutedColor,
  onChangeText,
  onChangeHref,
  onSave,
  onClose,
}: LinkDialogProps) {
  return (
    <Dialog
      visible
      onClose={onClose}
      title={modal.isEdit ? "Edit Link" : "Insert Link"}
      closeLabel="Close link dialog"
      footer={
        <View className="flex-row items-center justify-between">
          {modal.isEdit ? (
            <DialogButton
              label="Remove"
              variant="destructive-ghost"
              onPress={onClose}
              icon={<TrashIcon size={15} color="#ef4444" />}
            />
          ) : (
            <View />
          )}

          <View className="flex-row items-center gap-x-2">
            <DialogButton
              label="Cancel"
              variant="secondary"
              onPress={onClose}
            />
            <DialogButton
              label={modal.isEdit ? "Save" : "Insert"}
              variant="primary"
              onPress={onSave}
            />
          </View>
        </View>
      }
    >
      <View className="gap-y-3">
        {!modal.isEdit && (
          <View className="gap-y-1">
            <Text className="font-display-semibold text-xs uppercase text-neutral-500 dark:text-neutral-400">
              Link Text
            </Text>
            <TextInput
              value={modal.text}
              onChangeText={onChangeText}
              placeholder="Optional display text"
              placeholderTextColor={mutedColor}
              className="font-display rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
            />
          </View>
        )}

        <View className="gap-y-1">
          <Text className="font-display-semibold text-xs uppercase text-neutral-500 dark:text-neutral-400">
            URL
          </Text>
          <TextInput
            value={modal.href}
            onChangeText={onChangeHref}
            placeholder="https://example.com"
            placeholderTextColor={mutedColor}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            autoFocus
            className="font-mono rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-slate-100"
          />
        </View>

        {modal.error && (
          <Text className="font-display text-xs text-red-600 dark:text-red-400">
            {modal.error}
          </Text>
        )}
      </View>
    </Dialog>
  );
}
