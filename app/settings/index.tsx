import "@/global.css";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import {
  CaretRightIcon,
  DeviceMobileIcon,
  MoonIcon,
  SunIcon,
} from "phosphor-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from "react-native";
import { useMMKVBoolean, useMMKVString } from "react-native-mmkv";
import { Uniwind, useUniwind } from "uniwind";
import RecentThreadCard from "@/src/components/RecentThreadCard";
import {
  DEVELOPER_SETTINGS_KEY,
  getNotificationSettings,
  getThemePreference,
  type NotificationFrequency,
  setNotificationSetting,
  setThemePreference,
  settings,
  type ThemePreference,
} from "@/src/lib/storage";
import { useApiKey } from "@/src/providers/keyProvider";
import { useNotificationSync } from "@/src/providers/notificationProvider";

const DEV_UNLOCK_TAPS = 15;
const DEV_TAP_RESET_MS = 3000;

const FREQUENCY_OPTIONS: { value: NotificationFrequency; label: string }[] = [
  { value: "hourly", label: "Hourly" },
  { value: "every_4_hours", label: "4 hrs" },
  { value: "daily_6pm", label: "Daily (6pm)" },
];

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function hourToDate(hour: number): Date {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return d;
}

function formatHour(hour: number): string {
  if (hour === 0) return "12:00 AM";
  if (hour === 12) return "12:00 PM";
  if (hour < 12) return `${hour}:00 AM`;
  return `${hour - 12}:00 PM`;
}

function getInitials(name: string | undefined): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function SettingsScreen() {
  const router = useRouter();
  const { theme } = useUniwind();
  const isDark = theme === "dark";

  const [developerSettings = false, setDeveloperSettings] = useMMKVBoolean(
    DEVELOPER_SETTINGS_KEY,
    settings ?? undefined,
  );
  const [largerCards = false, setLargerCards] = useMMKVBoolean(
    "ui.larger_cards",
    settings ?? undefined,
  );
  const [userName] = useMMKVString("user.name", settings ?? undefined);
  const [userEmail] = useMMKVString("user.email", settings ?? undefined);
  const [userAvatar] = useMMKVString("user.avatar", settings ?? undefined);
  const [userRegion] = useMMKVString(
    "user.default_region",
    settings ?? undefined,
  );

  const { clearApiKey } = useApiKey();
  const { updateSyncSettings } = useNotificationSync();

  const [notifSettings, setNotifSettings] = useState(getNotificationSettings);
  const [themePref, setThemePref] =
    useState<ThemePreference>(getThemePreference);
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);

  const devTapCountRef = useRef(0);
  const devTapTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (devTapTimeoutRef.current) {
        clearTimeout(devTapTimeoutRef.current);
      }
    };
  }, []);

  const handleNotificationsHeadingPress = useCallback(() => {
    if (developerSettings) return;

    devTapCountRef.current += 1;
    if (devTapTimeoutRef.current) {
      clearTimeout(devTapTimeoutRef.current);
    }

    if (devTapCountRef.current >= DEV_UNLOCK_TAPS) {
      devTapCountRef.current = 0;
      setDeveloperSettings(true);
      return;
    }

    devTapTimeoutRef.current = setTimeout(() => {
      devTapCountRef.current = 0;
    }, DEV_TAP_RESET_MS);
  }, [developerSettings, setDeveloperSettings]);

  const handleThemeChange = useCallback((next: ThemePreference) => {
    setThemePreference(next);
    setThemePref(next);
    Uniwind.setTheme(next);
  }, []);

  const handleNotificationChange = useCallback(
    async <K extends keyof typeof notifSettings>(
      key: K,
      value: (typeof notifSettings)[K],
    ) => {
      setNotificationSetting(key, value);
      setNotifSettings((prev) => ({ ...prev, [key]: value }));
      await updateSyncSettings();
    },
    [updateSyncSettings],
  );

  const handleLogoutPress = useCallback(() => {
    Alert.alert(
      "Log out?",
      "You will need to re-enter your EdSTEM API key to sign back in.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Log out",
          style: "destructive",
          onPress: async () => {
            try {
              await clearApiKey();
            } catch (e) {
              console.error("Error clearing API key:", e);
            }
          },
        },
      ],
    );
  }, [clearApiKey]);

  const iconColor = isDark ? "#e5e5e5" : "#262626";
  const mutedIconColor = isDark ? "#a3a3a3" : "#737373";
  const switchTrackOff = isDark ? "#3f3f46" : "#d4d4d8";
  const avatarUri =
    userAvatar && userRegion
      ? `https://static.${userRegion}.edusercontent.com/avatars/${userAvatar}?s=128&fallback=1`
      : null;

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="px-5 py-5 pb-10"
    >
      <View className="w-full max-w-xl self-center gap-y-6">
        {/* ACCOUNT */}
        <View className="gap-y-3">
          <Text className="font-display-bold text-2xl text-black dark:text-white">
            Account
          </Text>

          <View className="flex-row items-center gap-x-3">
            {avatarUri ? (
              <Image
                source={{ uri: avatarUri }}
                contentFit="cover"
                style={{ width: 48, height: 48, borderRadius: 24 }}
              />
            ) : (
              <View className="size-12 shrink-0 items-center justify-center rounded-full bg-[#71059f]">
                <Text className="font-display-bold text-lg text-white">
                  {getInitials(userName)}
                </Text>
              </View>
            )}

            <View className="min-w-0 flex-1">
              <Text
                numberOfLines={1}
                className="font-display-bold text-lg text-black dark:text-white"
              >
                {userName ?? "Loading..."}
              </Text>
              <View className="flex-row items-center gap-x-2">
                <Text
                  numberOfLines={1}
                  className="min-w-0 shrink font-mono text-xs text-neutral-500 dark:text-neutral-400"
                >
                  {userEmail ?? "Loading..."}
                </Text>
                {userRegion && (
                  <View className="shrink-0 rounded border border-neutral-200 px-1.5 py-0.5 dark:border-neutral-800">
                    <Text className="font-mono text-[10px] uppercase text-neutral-500 dark:text-neutral-400">
                      {userRegion}
                    </Text>
                  </View>
                )}
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Log out"
              onPress={handleLogoutPress}
              className="shrink-0 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 active:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:active:bg-red-950"
            >
              <Text className="font-display-semibold text-sm text-red-600 dark:text-red-400">
                Logout
              </Text>
            </Pressable>
          </View>
        </View>

        <View className="h-px bg-neutral-200 dark:bg-neutral-800" />

        {/* DISPLAY */}
        <View className="gap-y-4">
          <Text className="font-display-bold text-2xl text-black dark:text-white">
            Display
          </Text>

          {/* Theme */}
          <View className="flex-row items-center justify-between gap-x-3">
            <Text className="font-display-semibold text-base text-black dark:text-white">
              Theme
            </Text>
            <View className="w-44 flex-row rounded-xl border border-neutral-200 bg-neutral-100 p-1 dark:border-neutral-800 dark:bg-neutral-900">
              {THEME_OPTIONS.map((opt) => {
                const selected = themePref === opt.value;
                const optIconColor = selected ? "#ffffff" : iconColor;
                return (
                  <Pressable
                    key={opt.value}
                    accessibilityRole="button"
                    accessibilityLabel={`${opt.label} theme`}
                    accessibilityState={{ selected }}
                    onPress={() => handleThemeChange(opt.value)}
                    className={`flex-1 items-center justify-center rounded-lg py-2 ${
                      selected ? "bg-[#71059f]" : ""
                    }`}
                  >
                    {opt.value === "system" && (
                      <DeviceMobileIcon size={18} color={optIconColor} />
                    )}
                    {opt.value === "light" && (
                      <SunIcon size={18} color={optIconColor} />
                    )}
                    {opt.value === "dark" && (
                      <MoonIcon size={18} color={optIconColor} />
                    )}
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Card Layout */}
          <View className="flex-row items-center justify-between gap-x-3">
            <Text className="font-display-semibold text-base text-black dark:text-white">
              Card Layout
            </Text>
            <View className="w-50 flex-row rounded-xl border border-neutral-200 bg-neutral-100 p-1 dark:border-neutral-800 dark:bg-neutral-900">
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: !largerCards }}
                onPress={() => setLargerCards(false)}
                className={`flex-1 items-center justify-center rounded-lg py-1.5 ${
                  !largerCards ? "bg-[#71059f]" : ""
                }`}
              >
                <Text
                  className={`font-display-semibold text-sm  ${
                    !largerCards
                      ? "text-white"
                      : "text-neutral-700 dark:text-neutral-300"
                  }`}
                >
                  Compact
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: largerCards }}
                onPress={() => setLargerCards(true)}
                className={`flex-1 items-center justify-center rounded-lg py-1.5 ${
                  largerCards ? "bg-[#71059f]" : ""
                }`}
              >
                <Text
                  className={`font-display-semibold text-sm ${
                    largerCards
                      ? "text-white"
                      : "text-neutral-700 dark:text-neutral-300"
                  }`}
                >
                  Comfy
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Card Preview (Card) */}
          <View className="rounded-2xl border border-neutral-200 bg-neutral-100 px-2 pt-3 pb-1 dark:border-neutral-800 dark:bg-neutral-900">
            <Text className="font-mono mb-2 px-1.5 text-[10px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Preview
            </Text>
            <RecentThreadCard
              title="Assignment 2 clarification on recursion"
              courseCode="CS101"
              colour="#16DB93"
              replyCount={12}
              viewCount={84}
              voteCount={9}
              largerCards={largerCards}
            />
          </View>
        </View>

        <View className="h-px bg-neutral-200 dark:bg-neutral-800" />

        {/* NOTIFICATIONS */}
        <View className="gap-y-4">
          <Pressable
            onPress={handleNotificationsHeadingPress}
            accessible={false}
          >
            <Text className="font-display-bold text-2xl text-black dark:text-white">
              Notifications
            </Text>
          </Pressable>

          {/* Enable notifications */}
          <View className="flex-row items-center justify-between gap-x-3">
            <View className="flex-1">
              <Text className="font-display-semibold text-base text-black dark:text-white">
                Enable notifications
              </Text>
              <Text className="font-display text-xs text-neutral-500 dark:text-neutral-400">
                Background thread alerts
              </Text>
            </View>
            <Switch
              trackColor={{ false: switchTrackOff, true: "#a855f7" }}
              thumbColor={
                Platform.OS === "android"
                  ? notifSettings.enabled
                    ? "#70069e"
                    : "#f4f3f4"
                  : undefined
              }
              ios_backgroundColor={switchTrackOff}
              onValueChange={(v) => handleNotificationChange("enabled", v)}
              value={notifSettings.enabled}
            />
          </View>

          {notifSettings.enabled && (
            <>
              <View className="h-px bg-neutral-100 dark:bg-neutral-900" />

              {/* Frequency */}
              <View className="flex-row items-center justify-between gap-x-3">
                <Text className="font-display-semibold shrink-0 text-base text-black dark:text-white">
                  Frequency
                </Text>
                <View className="flex-row rounded-xl border border-neutral-200 bg-neutral-100 p-1 dark:border-neutral-800 dark:bg-neutral-900">
                  {FREQUENCY_OPTIONS.map((opt) => {
                    const selected = notifSettings.frequency === opt.value;
                    return (
                      <Pressable
                        key={opt.value}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() =>
                          handleNotificationChange("frequency", opt.value)
                        }
                        className={`items-center justify-center rounded-lg px-2.5 py-1.5 ${
                          selected ? "bg-[#71059f]" : ""
                        }`}
                      >
                        <Text
                          className={`font-display-semibold text-sm ${
                            selected
                              ? "text-white"
                              : "text-neutral-700 dark:text-neutral-300"
                          }`}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View className="h-px bg-neutral-100 dark:bg-neutral-900" />

              {/* Sleep hours */}
              <View className="gap-y-3">
                <View className="flex-row items-center justify-between gap-x-3">
                  <View className="flex-1">
                    <Text className="font-display-semibold text-base text-black dark:text-white">
                      Sleep hours
                    </Text>
                    <Text className="font-display text-xs text-neutral-500 dark:text-neutral-400">
                      Mute overnight alerts
                    </Text>
                  </View>
                  <Switch
                    trackColor={{ false: switchTrackOff, true: "#a855f7" }}
                    thumbColor={
                      Platform.OS === "android"
                        ? notifSettings.sleepHoursEnabled
                          ? "#70069e"
                          : "#f4f3f4"
                        : undefined
                    }
                    ios_backgroundColor={switchTrackOff}
                    onValueChange={(v) =>
                      handleNotificationChange("sleepHoursEnabled", v)
                    }
                    value={notifSettings.sleepHoursEnabled}
                  />
                </View>

                {notifSettings.sleepHoursEnabled && (
                  <View className="gap-y-2">
                    <View className="flex-row items-center gap-x-2.5">
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Sleep hours start time"
                        onPress={() => {
                          setShowEndPicker(false);
                          setShowStartPicker((v) => !v);
                        }}
                        className="flex-row items-center gap-x-1.5 rounded-xl border border-neutral-200 bg-neutral-100 px-3 py-2 active:bg-neutral-200 dark:border-neutral-800 dark:bg-neutral-900 dark:active:bg-neutral-800"
                      >
                        <Text className="font-display text-sm text-neutral-500 dark:text-neutral-400">
                          From
                        </Text>
                        <Text className="font-mono-semibold text-xs text-black dark:text-white">
                          {formatHour(notifSettings.sleepHoursStart)}
                        </Text>
                      </Pressable>

                      <Text className="font-display text-sm text-neutral-400 dark:text-neutral-600">
                        →
                      </Text>

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Sleep hours end time"
                        onPress={() => {
                          setShowStartPicker(false);
                          setShowEndPicker((v) => !v);
                        }}
                        className="flex-row items-center gap-x-1.5 rounded-xl border border-neutral-200 bg-neutral-100 px-3 py-2 active:bg-neutral-200 dark:border-neutral-800 dark:bg-neutral-900 dark:active:bg-neutral-800"
                      >
                        <Text className="font-display text-sm text-neutral-500 dark:text-neutral-400">
                          To
                        </Text>
                        <Text className="font-mono-semibold text-xs text-black dark:text-white">
                          {formatHour(notifSettings.sleepHoursEnd)}
                        </Text>
                      </Pressable>
                    </View>

                    {showStartPicker && (
                      <DateTimePicker
                        mode="time"
                        value={hourToDate(notifSettings.sleepHoursStart)}
                        onValueChange={(_event, date) => {
                          setShowStartPicker(false);
                          if (date) {
                            handleNotificationChange(
                              "sleepHoursStart",
                              date.getHours(),
                            );
                          }
                        }}
                        onDismiss={() => setShowStartPicker(false)}
                        is24Hour={false}
                      />
                    )}

                    {showEndPicker && (
                      <DateTimePicker
                        mode="time"
                        value={hourToDate(notifSettings.sleepHoursEnd)}
                        onValueChange={(_event, date) => {
                          setShowEndPicker(false);
                          if (date) {
                            handleNotificationChange(
                              "sleepHoursEnd",
                              date.getHours(),
                            );
                          }
                        }}
                        onDismiss={() => setShowEndPicker(false)}
                        is24Hour={false}
                      />
                    )}
                  </View>
                )}
              </View>
            </>
          )}
        </View>

        {/* HIDDEN DEVELOPER SETTINGS MENU */}
        {developerSettings && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Developer Settings"
            onPress={() => router.navigate("/settings/developer")}
            className="flex-row items-center justify-between rounded-2xl border border-neutral-200 bg-neutral-100 px-4 py-3.5 active:bg-neutral-200 dark:border-neutral-800 dark:bg-neutral-900 dark:active:bg-neutral-800"
          >
            <Text className="font-display-bold text-base text-black dark:text-white">
              Developer Settings
            </Text>
            <CaretRightIcon size={18} color={mutedIconColor} weight="bold" />
          </Pressable>
        )}
      </View>
    </ScrollView>
  );
}
