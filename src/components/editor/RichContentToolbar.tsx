import {
  ArrowUUpLeftIcon,
  ArrowUUpRightIcon,
  BrowserIcon,
  CodeBlockIcon,
  CodeIcon,
  EyeSlashIcon,
  FunctionIcon,
  InfoIcon,
  LinkIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  QuotesIcon,
  TextBIcon,
  TextHOneIcon,
  TextHTwoIcon,
  TextItalicIcon,
  TextUnderlineIcon,
  VideoCameraIcon,
} from "phosphor-react-native";
import type React from "react";
import {
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useUniwind } from "uniwind";
import {
  type ActiveFormats,
  type EditorViewMode,
  EMPTY_ACTIVE_FORMATS,
} from "@/src/components/editor/types";

export const SPLIT_VIEW_MIN_WIDTH = 720;

interface ToolbarAction {
  id: string;
  label: string;
  isActive?: (formats: ActiveFormats) => boolean;
  icon: (color: string) => React.ReactNode;
}

type ToolbarItem = ToolbarAction | { id: string; separator: true };

const TOP_TOOLBAR_ACTIONS: ToolbarAction[] = [
  {
    id: "bold",
    label: "Bold",
    isActive: (f) => f.bold,
    icon: (color) => <TextBIcon size={17} color={color} weight="bold" />,
  },
  {
    id: "italic",
    label: "Italic",
    isActive: (f) => f.italic,
    icon: (color) => <TextItalicIcon size={17} color={color} />,
  },
  {
    id: "underline",
    label: "Underline",
    isActive: (f) => f.underline,
    icon: (color) => <TextUnderlineIcon size={17} color={color} />,
  },
  {
    id: "spoiler",
    label: "Spoiler",
    isActive: (f) => f.spoiler,
    icon: (color) => <EyeSlashIcon size={17} color={color} />,
  },
  {
    id: "code",
    label: "Inline code",
    isActive: (f) => f.code,
    icon: (color) => <CodeIcon size={17} color={color} />,
  },
  {
    id: "heading1",
    label: "Heading 1",
    isActive: (f) => f.heading && f.headingLevel === 1,
    icon: (color) => <TextHOneIcon size={17} color={color} />,
  },
  {
    id: "heading2",
    label: "Heading 2",
    isActive: (f) => f.heading && f.headingLevel === 2,
    icon: (color) => <TextHTwoIcon size={17} color={color} />,
  },
  {
    id: "bullet",
    label: "Bullet list",
    isActive: (f) => f.bullet,
    icon: (color) => <ListBulletsIcon size={17} color={color} />,
  },
  {
    id: "numbered",
    label: "Numbered list",
    isActive: (f) => f.numbered,
    icon: (color) => <ListNumbersIcon size={17} color={color} />,
  },
  {
    id: "quote",
    label: "Blockquote",
    isActive: (f) => f.quote,
    icon: (color) => <QuotesIcon size={17} color={color} />,
  },
  {
    id: "callout",
    label: "Callout",
    isActive: (f) => f.callout,
    icon: (color) => <InfoIcon size={17} color={color} />,
  },
];

const BOTTOM_TOOLBAR_ITEMS: ToolbarItem[] = [
  {
    id: "codeblock",
    label: "Code block",
    isActive: (f) => f.codeblock,
    icon: (color) => <CodeBlockIcon size={17} color={color} />,
  },
  {
    id: "websnippet",
    label: "Web snippet",
    isActive: (f) => f.websnippet,
    icon: (color) => <BrowserIcon size={17} color={color} />,
  },
  {
    id: "separator-blocks-inserts",
    separator: true,
  },
  {
    id: "link",
    label: "Insert link",
    isActive: (f) => f.link,
    icon: (color) => <LinkIcon size={17} color={color} />,
  },
  {
    id: "math",
    label: "LaTeX equation",
    icon: (color) => <FunctionIcon size={17} color={color} />,
  },
  {
    id: "video",
    label: "Insert video",
    icon: (color) => <VideoCameraIcon size={17} color={color} />,
  },
];

export interface RichContentToolbarProps {
  activeFormats?: ActiveFormats;
  onToolbarAction: (actionId: string) => void;
  viewMode?: EditorViewMode;
  onChangeViewMode?: (mode: EditorViewMode) => void;
  allowSplitView?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  editable?: boolean;
}

export function RichContentToolbar({
  activeFormats = EMPTY_ACTIVE_FORMATS,
  onToolbarAction,
  viewMode = "raw",
  onChangeViewMode,
  allowSplitView,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  editable = true,
}: RichContentToolbarProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const iconColor = isDark ? "#e2e8f0" : "#374151";
  const { width: windowWidth } = useWindowDimensions();

  const canSplitView = allowSplitView ?? windowWidth >= SPLIT_VIEW_MIN_WIDTH;
  const effectiveViewMode: EditorViewMode =
    viewMode === "both" && !canSplitView ? "raw" : viewMode;
  const isReadOnlyPreview = effectiveViewMode === "preview";
  const actionsEditable = editable && !isReadOnlyPreview;
  const undoEnabled = actionsEditable && canUndo;
  const redoEnabled = actionsEditable && canRedo;
  const modeOptions: readonly {
    mode: EditorViewMode;
    label: string;
    a11yLabel: string;
  }[] = canSplitView
    ? [
        { mode: "raw", label: "Edit", a11yLabel: "Edit mode" },
        { mode: "both", label: "Both", a11yLabel: "Both mode" },
        { mode: "preview", label: "Preview", a11yLabel: "Preview mode" },
      ]
    : [
        { mode: "raw", label: "Edit", a11yLabel: "Edit mode" },
        { mode: "preview", label: "Preview", a11yLabel: "Preview mode" },
      ];

  return (
    <View className="border-y border-gray-200 bg-white/95 dark:border-neutral-800 dark:bg-neutral-950">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        contentContainerStyle={{
          paddingHorizontal: 12,
          paddingTop: 6,
          paddingBottom: 4,
          gap: 6,
        }}
      >
        {TOP_TOOLBAR_ACTIONS.map((action) => {
          const active =
            actionsEditable && Boolean(action.isActive?.(activeFormats));
          return (
            <Pressable
              key={action.id}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              accessibilityState={{
                selected: active,
                disabled: !actionsEditable,
              }}
              disabled={!actionsEditable}
              onPress={() => onToolbarAction(action.id)}
              className={`size-9 items-center justify-center rounded-lg border ${
                active
                  ? "border-[#70069e] bg-[#70069e]"
                  : "border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950"
              } ${actionsEditable ? "" : "opacity-40"}`}
            >
              {action.icon(active ? "#ffffff" : iconColor)}
            </Pressable>
          );
        })}
      </ScrollView>

      <View className="flex-row items-center border-t border-gray-100 dark:border-neutral-900">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          className="flex-1"
          contentContainerStyle={{
            paddingHorizontal: 12,
            paddingTop: 4,
            paddingBottom: 6,
            gap: 6,
            alignItems: "center",
          }}
        >
          {BOTTOM_TOOLBAR_ITEMS.map((item) => {
            if ("separator" in item) {
              return (
                <View
                  key={item.id}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                  className="mx-0.5 h-6 w-px bg-gray-300 dark:bg-neutral-700"
                />
              );
            }
            const active =
              actionsEditable && Boolean(item.isActive?.(activeFormats));
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                accessibilityState={{
                  selected: active,
                  disabled: !actionsEditable,
                }}
                disabled={!actionsEditable}
                onPress={() => onToolbarAction(item.id)}
                className={`size-9 items-center justify-center rounded-lg border ${
                  active
                    ? "border-[#70069e] bg-[#70069e]"
                    : "border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950"
                } ${actionsEditable ? "" : "opacity-40"}`}
              >
                {item.icon(active ? "#ffffff" : iconColor)}
              </Pressable>
            );
          })}
        </ScrollView>

        {(onChangeViewMode || onUndo || onRedo) && (
          <View className="flex-row items-center gap-x-1.5 border-l border-gray-200 pt-1 pr-3 pb-1.5 pl-2 dark:border-neutral-800">
            {onChangeViewMode && (
              <View className="h-9 flex-row items-center rounded-lg border border-gray-300 bg-gray-100 p-0.5 dark:border-neutral-700 dark:bg-neutral-900">
                {modeOptions.map(({ mode, label, a11yLabel }) => {
                  const selected = effectiveViewMode === mode;
                  return (
                    <Pressable
                      key={mode}
                      accessibilityRole="button"
                      accessibilityLabel={a11yLabel}
                      accessibilityState={{ selected, disabled: !editable }}
                      disabled={!editable}
                      onPress={() => onChangeViewMode(mode)}
                      className={`h-full items-center justify-center rounded-md px-2 ${
                        selected
                          ? "bg-[#70069e]"
                          : "bg-transparent active:bg-gray-200 dark:active:bg-neutral-800"
                      }`}
                    >
                      <Text
                        className={`font-display-semibold text-center text-xs leading-3.5 ${
                          selected
                            ? "text-white"
                            : "text-gray-600 dark:text-slate-300"
                        }`}
                        style={{ includeFontPadding: false }}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {onUndo && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Undo"
                accessibilityState={{ disabled: !undoEnabled }}
                disabled={!undoEnabled}
                onPress={onUndo}
                className={`size-9 items-center justify-center rounded-lg border border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950 ${
                  undoEnabled ? "" : "opacity-35"
                }`}
              >
                <ArrowUUpLeftIcon size={16} color={iconColor} />
              </Pressable>
            )}
            {onRedo && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Redo"
                accessibilityState={{ disabled: !redoEnabled }}
                disabled={!redoEnabled}
                onPress={onRedo}
                className={`size-9 items-center justify-center rounded-lg border border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950 ${
                  redoEnabled ? "" : "opacity-35"
                }`}
              >
                <ArrowUUpRightIcon size={16} color={iconColor} />
              </Pressable>
            )}
          </View>
        )}
      </View>
    </View>
  );
}
