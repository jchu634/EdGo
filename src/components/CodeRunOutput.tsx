import { cn } from "cn";
import { XIcon } from "phosphor-react-native";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { CodeRunResultT } from "@/src/lib/codeRunner";

interface CodeRunOutputProps {
  running: boolean;
  runResult: CodeRunResultT | null;
  runError: string | null;
  onClear?: () => void;
  className?: string;
}

export default function CodeRunOutput({
  running,
  runResult,
  runError,
  onClear,
  className,
}: CodeRunOutputProps) {
  return (
    <>
      {running ? (
        <View className={cn("rounded-lg bg-gray-900 p-3", className)}>
          <Text className="font-mono text-sm text-gray-400">Running…</Text>
        </View>
      ) : null}

      {runResult ? (
        <View className={cn("overflow-hidden rounded-lg", className)}>
          <View
            className={cn(
              "flex-row items-center justify-between px-3 py-1.5",
              runResult.exit_code === 0 ? "bg-green-900" : "bg-red-900",
            )}
          >
            <Text className="font-mono-bold text-xs tracking-wide text-gray-100 uppercase">
              {runResult.exit_code === 0 ? "Success" : "Failed"} · exit{" "}
              {runResult.exit_code}
            </Text>
            {onClear ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear run output"
                hitSlop={8}
                onPress={onClear}
              >
                <XIcon size={13} color="#e5e7eb" />
              </Pressable>
            ) : null}
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="bg-gray-900 p-3"
          >
            <View>
              {runResult.stdout ? (
                <Text className="font-mono text-sm text-gray-100" selectable>
                  {runResult.stdout}
                </Text>
              ) : null}
              {runResult.stderr ? (
                <Text className="font-mono text-sm text-red-400" selectable>
                  {runResult.stderr}
                </Text>
              ) : null}
              {!runResult.stdout && !runResult.stderr ? (
                <Text className="font-mono text-sm text-gray-500">
                  (no output)
                </Text>
              ) : null}
            </View>
          </ScrollView>
        </View>
      ) : null}

      {runError ? (
        <View className={cn("rounded-lg bg-red-950 p-3", className)}>
          <View className="mb-1 flex-row items-center justify-between">
            <Text className="font-mono-bold text-xs tracking-wide text-red-300 uppercase">
              Error
            </Text>
            {onClear ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss error"
                hitSlop={8}
                onPress={onClear}
              >
                <XIcon size={13} color="#fca5a5" />
              </Pressable>
            ) : null}
          </View>
          <Text className="font-mono text-sm text-red-300" selectable>
            {runError}
          </Text>
        </View>
      ) : null}
    </>
  );
}
