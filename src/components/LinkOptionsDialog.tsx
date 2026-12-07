import * as Clipboard from "expo-clipboard";
import { ArrowSquareOutIcon, CheckIcon, CopyIcon } from "phosphor-react-native";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useUniwind } from "uniwind";
import { Dialog, DialogButton } from "@/src/components/Dialog";

export interface LinkOptionsDialogProps {
  href: string;
  onOpenUrl: (url: string) => void;
  onClose: () => void;
}

export default function LinkOptionsDialog({
  href,
  onOpenUrl,
  onClose,
}: LinkOptionsDialogProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const [copied, setCopied] = useState(false);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) {
        clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    await Clipboard.setStringAsync(href);
    setCopied(true);
    if (copyTimeoutRef.current) {
      clearTimeout(copyTimeoutRef.current);
    }
    copyTimeoutRef.current = setTimeout(() => {
      copyTimeoutRef.current = null;
      onClose();
    }, 800);
  }

  function handleOpen() {
    onClose();
    onOpenUrl(href);
  }

  return (
    <Dialog
      visible
      onClose={onClose}
      title="Link Options"
      closeLabel="Close link options"
      size="sm"
      footer={
        <View className="flex-row items-center gap-x-2">
          <DialogButton
            label={copied ? "Copied!" : "Copy Link"}
            variant={copied ? "success" : "secondary"}
            fullWidth
            onPress={handleCopy}
            icon={
              copied ? (
                <CheckIcon
                  size={15}
                  color={isDark ? "#34d399" : "#047857"}
                  weight="bold"
                />
              ) : (
                <CopyIcon
                  size={15}
                  color={isDark ? "#e2e8f0" : "#374151"}
                  weight="bold"
                />
              )
            }
          />
          <DialogButton
            label="Open Link"
            variant="primary"
            fullWidth
            onPress={handleOpen}
            icon={
              <ArrowSquareOutIcon size={15} color="#ffffff" weight="bold" />
            }
          />
        </View>
      }
    >
      <View className="rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5 dark:border-neutral-800 dark:bg-neutral-950">
        <Text
          className="font-mono text-xs leading-4 text-neutral-700 dark:text-neutral-300"
          numberOfLines={3}
          ellipsizeMode="middle"
          selectable
        >
          {href}
        </Text>
      </View>
    </Dialog>
  );
}
