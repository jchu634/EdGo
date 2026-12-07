import { Text, TextInput, View } from "react-native";
import { Dialog, DialogButton } from "@/src/components/Dialog";
import type { VideoModalState } from "@/src/lib/editorReducer";

export interface VideoDialogProps {
  modal: VideoModalState;
  mutedColor: string;
  onChangeSrc: (src: string) => void;
  onSave: () => void;
  onClose: () => void;
}

export function VideoDialog({
  modal,
  mutedColor,
  onChangeSrc,
  onSave,
  onClose,
}: VideoDialogProps) {
  return (
    <Dialog
      visible
      onClose={onClose}
      title={modal.editVideoBlockId ? "Edit Video" : "Insert Video"}
      closeLabel="Close video dialog"
      footer={
        <View className="flex-row items-center justify-end gap-x-2">
          <DialogButton label="Cancel" variant="secondary" onPress={onClose} />
          <DialogButton
            label={modal.editVideoBlockId ? "Save" : "Insert"}
            variant="primary"
            onPress={onSave}
          />
        </View>
      }
    >
      <View className="gap-y-3">
        <View className="gap-y-1">
          <Text className="font-display-semibold text-xs uppercase text-neutral-500 dark:text-neutral-400">
            Video URL
          </Text>
          <TextInput
            value={modal.src}
            onChangeText={onChangeSrc}
            placeholder="https://www.youtube.com/watch?v=..."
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
