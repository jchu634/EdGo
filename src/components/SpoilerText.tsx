import { cn } from "cn";
import { useState } from "react";
import { Pressable, View } from "react-native";

export default function SpoilerText({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isBlurred, setIsBlurred] = useState(true);

  return (
    <Pressable
      onPress={() => {
        setIsBlurred((prev) => !prev);
      }}
    >
      <View
        pointerEvents={isBlurred ? "none" : "auto"}
        className={cn("mb-2", isBlurred && "blur-sm")}
      >
        {children}
      </View>
    </Pressable>
  );
}
