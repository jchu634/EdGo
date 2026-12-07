import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { useState } from "react";
import { Text, View } from "react-native";
import { useMMKVString } from "react-native-mmkv";
import { useUniwind } from "uniwind";
import { settings } from "@/src/lib/storage";

interface UserAvatarProps {
  size: number;
  variant?: "default" | "header";
}

function getFirstInitial(name: string | undefined): string | null {
  const trimmed = name?.trim();
  if (!trimmed) return null;
  return trimmed.charAt(0).toUpperCase();
}

export default function UserAvatar({
  size,
  variant = "default",
}: UserAvatarProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const [userName] = useMMKVString("user.name", settings ?? undefined);
  const [userAvatar] = useMMKVString("user.avatar", settings ?? undefined);
  const [userRegion] = useMMKVString(
    "user.default_region",
    settings ?? undefined,
  );
  const [failedUri, setFailedUri] = useState<string | null>(null);

  const avatarUri =
    userAvatar && userRegion
      ? `https://static.${userRegion}.edusercontent.com/avatars/${userAvatar}?s=128&fallback=1`
      : null;

  const radius = size / 2;
  const isHeader = variant === "header";
  const backgroundColor = isDark ? "#1d4ed8" : "#3b82f6";

  if (avatarUri && failedUri !== avatarUri) {
    return (
      <Image
        source={{ uri: avatarUri }}
        contentFit="cover"
        onError={() => setFailedUri(avatarUri)}
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor,
          flexShrink: 0,
        }}
      />
    );
  }

  const initial = getFirstInitial(userName);

  if (isHeader && !initial) {
    return <Ionicons name="person" size={24} color="white" />;
  }

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        overflow: "hidden",
      }}
    >
      <Text
        className="font-display-bold text-white"
        style={{
          fontSize: Math.round(size * (isHeader ? 0.4 : 0.52)),
          lineHeight: Math.round(size * (isHeader ? 0.44 : 0.56)),
        }}
      >
        {initial ?? "?"}
      </Text>
    </View>
  );
}
