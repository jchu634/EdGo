import "@/global.css";
import { useRouter } from "expo-router";
import { useCallback } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from "react-native";
import { useMMKVBoolean } from "react-native-mmkv";
import { useUniwind } from "uniwind";
import { clearAllDrafts } from "@/src/lib/drafts";
import { sendTestNotification } from "@/src/lib/notifications";
import {
  clearCourseCache,
  clearThreadCache,
  DEVELOPER_SETTINGS_KEY,
  EXPERIMENTAL_WYSIWYG_EDITOR_KEY,
  settings,
} from "@/src/lib/storage";
import { useDialog } from "@/src/providers/modalProvider";

export default function DeveloperSettingsScreen() {
  const router = useRouter();
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const { showDialog } = useDialog();

  const [developerSettings = false, setDeveloperSettings] = useMMKVBoolean(
    DEVELOPER_SETTINGS_KEY,
    settings ?? undefined,
  );
  const [experimentalWysiwyg = false, setExperimentalWysiwyg] = useMMKVBoolean(
    EXPERIMENTAL_WYSIWYG_EDITOR_KEY,
    settings ?? undefined,
  );

  const handleToggleDeveloperMode = useCallback(
    (enabled: boolean) => {
      setDeveloperSettings(enabled);
      if (!enabled && router.canGoBack()) {
        router.back();
      }
    },
    [router, setDeveloperSettings],
  );

  const confirmAction = useCallback(
    (
      title: string,
      message: string,
      confirmLabel: string,
      onConfirm: () => void,
    ) => {
      showDialog({
        title,
        message,
        variant: "destructive",
        confirmLabel,
        cancelLabel: "Cancel",
        onConfirm,
      });
    },
    [showDialog],
  );

  const switchTrackOff = isDark ? "#3f3f46" : "#d4d4d8";

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      style={{ backgroundColor: isDark ? "#000000" : "#ffffff" }}
      contentContainerClassName="px-5 py-5 pb-10"
    >
      <View className="w-full max-w-xl self-center gap-y-6">
        {/* Developer Mode Master Toggle */}
        <View className="flex-row items-center justify-between gap-x-3">
          <View className="flex-1">
            <Text className="font-display-semibold text-base text-black dark:text-white">
              Developer Mode
            </Text>
            <Text className="font-display text-xs text-neutral-500 dark:text-neutral-400">
              Turn off to hide this menu again
            </Text>
          </View>
          <Switch
            trackColor={{ false: switchTrackOff, true: "#a855f7" }}
            thumbColor={
              Platform.OS === "android"
                ? developerSettings
                  ? "#70069e"
                  : "#f4f3f4"
                : undefined
            }
            ios_backgroundColor={switchTrackOff}
            onValueChange={handleToggleDeveloperMode}
            value={developerSettings}
          />
        </View>

        <View className="h-px bg-neutral-200 dark:bg-neutral-800" />

        {/* Experiments */}
        <View className="gap-y-4">
          <Text className="font-display-bold text-xl text-black dark:text-white">
            Experiments
          </Text>

          <View className="flex-row items-center justify-between gap-x-3">
            <View className="flex-1">
              <Text className="font-display-semibold text-base text-black dark:text-white">
                Experimental WYSIWYG Preview
              </Text>
              <Text className="font-display text-xs text-neutral-500 dark:text-neutral-400">
                Use the experimental editable WYSIWYG view in Preview mode
                instead of a read-only rendered preview
              </Text>
            </View>
            <Switch
              trackColor={{ false: switchTrackOff, true: "#a855f7" }}
              thumbColor={
                Platform.OS === "android"
                  ? experimentalWysiwyg
                    ? "#70069e"
                    : "#f4f3f4"
                  : undefined
              }
              ios_backgroundColor={switchTrackOff}
              onValueChange={setExperimentalWysiwyg}
              value={experimentalWysiwyg}
            />
          </View>
        </View>

        <View className="h-px bg-neutral-200 dark:bg-neutral-800" />

        {/* Diagnostics */}
        <View className="gap-y-3">
          <Text className="font-display-bold text-xl text-black dark:text-white">
            Diagnostics
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={sendTestNotification}
            className="items-center rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 active:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:active:bg-emerald-950"
          >
            <Text className="font-display-semibold text-base text-emerald-700 dark:text-emerald-400">
              Send Test Notification
            </Text>
          </Pressable>
        </View>

        <View className="h-px bg-neutral-200 dark:bg-neutral-800" />

        {/* Storage & Caches */}
        <View className="gap-y-3">
          <Text className="font-display-bold text-xl text-black dark:text-white">
            Storage &amp; Caches
          </Text>

          <Pressable
            accessibilityRole="button"
            onPress={() =>
              confirmAction(
                "Purge course cache?",
                "Cached course metadata and roles will be cleared and re-fetched.",
                "Purge",
                () => clearCourseCache(),
              )
            }
            className="items-center rounded-xl border border-red-200 bg-red-50 px-4 py-3 active:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:active:bg-red-950"
          >
            <Text className="font-display-semibold text-base text-red-600 dark:text-red-400">
              Purge Course Cache
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() =>
              confirmAction(
                "Purge thread cache?",
                "Cached thread details and parsed XML will be cleared.",
                "Purge",
                () => clearThreadCache(),
              )
            }
            className="items-center rounded-xl border border-red-200 bg-red-50 px-4 py-3 active:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:active:bg-red-950"
          >
            <Text className="font-display-semibold text-base text-red-600 dark:text-red-400">
              Purge Thread Cache
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() =>
              confirmAction(
                "Clear all drafts?",
                "All saved thread and comment drafts will be permanently deleted.",
                "Clear",
                () => clearAllDrafts(),
              )
            }
            className="items-center rounded-xl border border-red-200 bg-red-50 px-4 py-3 active:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:active:bg-red-950"
          >
            <Text className="font-display-semibold text-base text-red-600 dark:text-red-400">
              Clear All Drafts
            </Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}
