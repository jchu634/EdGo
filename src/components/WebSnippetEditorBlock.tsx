import { cn } from "cn";
import { XIcon } from "phosphor-react-native";
import type React from "react";
import { useRef, useState } from "react";
import { Pressable, Text, type TextInput, View } from "react-native";
import { useUniwind } from "uniwind";
import HighlightedCodeInput from "@/src/components/HighlightedCodeInput";

export type WebSnippetSection = "html" | "css" | "js";

const WEB_SNIPPET_SECTIONS: {
  key: WebSnippetSection;
  label: string;
  placeholder: string;
}[] = [
  {
    key: "html",
    label: "HTML",
    placeholder: "<!-- Write HTML here... -->",
  },
  {
    key: "css",
    label: "CSS",
    placeholder: "/* Write CSS here... */",
  },
  {
    key: "js",
    label: "JS",
    placeholder: "// Write JavaScript here...",
  },
];

export interface WebSnippetEditorBlockProps {
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
  initialHtml: string;
  initialCss: string;
  initialJs: string;
  editable?: boolean;
  onChangeFiles: (files: { html: string; css: string; js: string }) => void;
  onRemove: () => void;
  onFocus?: () => void;
}

export default function WebSnippetEditorBlock({
  inputRef,
  initialHtml,
  initialCss,
  initialJs,
  editable = true,
  onChangeFiles,
  onRemove,
  onFocus,
}: WebSnippetEditorBlockProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const mutedIconColor = isDark ? "#9ca3af" : "#6b7280";

  const [activeSection, setActiveSection] = useState<WebSnippetSection>("html");
  const filesRef = useRef({
    html: initialHtml,
    css: initialCss,
    js: initialJs,
  });

  const currentSectionMeta =
    WEB_SNIPPET_SECTIONS.find((s) => s.key === activeSection) ??
    WEB_SNIPPET_SECTIONS[0];

  const handleSectionChange = (
    section: WebSnippetSection,
    nextCode: string,
  ) => {
    filesRef.current = {
      ...filesRef.current,
      [section]: nextCode,
    };
    onChangeFiles({ ...filesRef.current });
  };

  return (
    <View className="overflow-hidden rounded-xl border border-gray-200 bg-gray-50 dark:border-neutral-800 dark:bg-neutral-950">
      {/* Header matching Attachment / block chrome */}
      <View className="flex-row items-center justify-between border-b border-gray-200 bg-gray-50 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-950">
        <Text className="font-display-semibold text-[11px] tracking-wide text-gray-500 uppercase dark:text-neutral-400">
          Web Snippet
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Remove web snippet"
          hitSlop={8}
          disabled={!editable}
          onPress={onRemove}
          className="rounded p-0.5 active:bg-gray-200 dark:active:bg-neutral-800"
        >
          <XIcon size={15} color={mutedIconColor} />
        </Pressable>
      </View>

      {/* Fixed HTML / CSS / JS section tabs */}
      <View className="flex-row border-b border-gray-200 bg-gray-50 px-2 pt-1.5 dark:border-neutral-800 dark:bg-neutral-950">
        {WEB_SNIPPET_SECTIONS.map((section) => {
          const selected = activeSection === section.key;
          return (
            <Pressable
              key={section.key}
              accessibilityRole="button"
              accessibilityLabel={`${section.label} section`}
              accessibilityState={{ selected }}
              onPress={() => setActiveSection(section.key)}
              className={cn(
                "mr-1 items-center justify-center rounded-t-md border-x border-t px-3 py-1.5",
                selected
                  ? isDark
                    ? "border-neutral-800 bg-gray-900"
                    : "border-gray-200 bg-white"
                  : "border-transparent bg-transparent",
              )}
            >
              <Text
                className={cn(
                  "font-display-semibold text-xs tracking-wide",
                  selected
                    ? "text-[#70069e] dark:text-purple-300"
                    : "text-gray-500 dark:text-neutral-400",
                )}
              >
                {section.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Active section syntax-highlighted editor */}
      <View className={isDark ? "bg-gray-900" : "bg-white"}>
        <HighlightedCodeInput
          key={activeSection}
          inputRef={inputRef}
          initialCode={filesRef.current[activeSection]}
          language={activeSection}
          lineNumbers
          editable={editable}
          placeholder={currentSectionMeta.placeholder}
          minHeight={84}
          onFocus={onFocus}
          onChangeCode={(nextCode) =>
            handleSectionChange(activeSection, nextCode)
          }
        />
      </View>

      {/* Footer note: previews not supported */}
      <View className="border-t border-gray-200 bg-gray-50 px-3 py-1.5 dark:border-neutral-800 dark:bg-neutral-950">
        <Text className="font-display text-[11px] text-gray-500 italic dark:text-neutral-400">
          Web snippet previews are not supported in EdGo.
        </Text>
      </View>
    </View>
  );
}
