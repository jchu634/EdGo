import {
  ArrowUUpLeftIcon,
  ArrowUUpRightIcon,
  CodeBlockIcon,
  CodeIcon,
  EyeIcon,
  EyeSlashIcon,
  FunctionIcon,
  InfoIcon,
  LinkIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  QuotesIcon,
  TextBIcon,
  TextHOneIcon,
  TextItalicIcon,
  TextUnderlineIcon,
} from "phosphor-react-native";
import type React from "react";
import { useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  Text,
  TextInput,
  type TextInputSelectionChangeEvent,
  View,
} from "react-native";
import { useUniwind } from "uniwind";
import type { EditorMode } from "@/src/lib/drafts";
import {
  edXmlToMarkdown,
  isValidEdXml,
  markdownToEdXml,
  parseEdXmlToAst,
} from "@/src/lib/edDocument";
import { renderXmlNode } from "@/src/lib/renderXML";

export type EditorTab = "write" | "preview" | "xml";

export interface RichContentEditorHandle {
  applyToolbarAction: (actionId: string) => void;
  focus: () => void;
}

interface Selection {
  start: number;
  end: number;
}

interface ToolbarAction {
  id: string;
  label: string;
  icon: (color: string) => React.ReactNode;
  apply: (
    value: string,
    selection: Selection,
  ) => { nextValue: string; nextSelection: Selection };
}

function wrapSelection(
  value: string,
  selection: Selection,
  before: string,
  after: string,
  placeholder: string,
): { nextValue: string; nextSelection: Selection } {
  const { start, end } = selection;
  const selected = value.slice(start, end);
  const inner = selected.length > 0 ? selected : placeholder;
  const inserted = `${before}${inner}${after}`;
  const nextValue = value.slice(0, start) + inserted + value.slice(end);
  const innerStart = start + before.length;
  return {
    nextValue,
    nextSelection: { start: innerStart, end: innerStart + inner.length },
  };
}

function prefixLine(
  value: string,
  selection: Selection,
  prefix: string,
  placeholder: string,
): { nextValue: string; nextSelection: Selection } {
  const { start, end } = selection;
  const selected = value.slice(start, end);
  const needsLeadingNewline = start > 0 && value[start - 1] !== "\n";
  const lead = needsLeadingNewline ? "\n" : "";
  const inner = selected.length > 0 ? selected : placeholder;
  const inserted = `${lead}${prefix}${inner}`;
  const nextValue = value.slice(0, start) + inserted + value.slice(end);
  const innerStart = start + lead.length + prefix.length;
  return {
    nextValue,
    nextSelection: { start: innerStart, end: innerStart + inner.length },
  };
}

function insertBlock(
  value: string,
  selection: Selection,
  before: string,
  after: string,
  placeholder: string,
): { nextValue: string; nextSelection: Selection } {
  const { start, end } = selection;
  const selected = value.slice(start, end);
  const needsLeadingNewline = start > 0 && value[start - 1] !== "\n";
  const lead = needsLeadingNewline ? "\n" : "";
  const inner = selected.length > 0 ? selected : placeholder;
  const inserted = `${lead}${before}${inner}${after}`;
  const nextValue = value.slice(0, start) + inserted + value.slice(end);
  const innerStart = start + lead.length + before.length;
  return {
    nextValue,
    nextSelection: { start: innerStart, end: innerStart + inner.length },
  };
}

// Minor (inline) formatting actions
const MINOR_TOOLBAR_ACTIONS: ToolbarAction[] = [
  {
    id: "bold",
    label: "Bold",
    icon: (color) => <TextBIcon size={17} color={color} weight="bold" />,
    apply: (v, sel) => wrapSelection(v, sel, "**", "**", "bold text"),
  },
  {
    id: "italic",
    label: "Italic",
    icon: (color) => <TextItalicIcon size={17} color={color} />,
    apply: (v, sel) => wrapSelection(v, sel, "*", "*", "italic text"),
  },
  {
    id: "underline",
    label: "Underline",
    icon: (color) => <TextUnderlineIcon size={17} color={color} />,
    apply: (v, sel) => wrapSelection(v, sel, "__", "__", "underlined"),
  },
  {
    id: "code",
    label: "Inline code",
    icon: (color) => <CodeIcon size={17} color={color} />,
    apply: (v, sel) => wrapSelection(v, sel, "`", "`", "code"),
  },
  {
    id: "link",
    label: "Insert link",
    icon: (color) => <LinkIcon size={17} color={color} />,
    apply: (v, sel) => {
      const selected = v.slice(sel.start, sel.end);
      if (selected.startsWith("http://") || selected.startsWith("https://")) {
        return wrapSelection(v, sel, "[link](", ")", selected);
      }
      return wrapSelection(v, sel, "[", "](https://)", "link text");
    },
  },
];

// Major (block-sized) formatting actions
const MAJOR_TOOLBAR_ACTIONS: ToolbarAction[] = [
  {
    id: "heading",
    label: "Heading",
    icon: (color) => <TextHOneIcon size={17} color={color} />,
    apply: (v, sel) => prefixLine(v, sel, "## ", "Heading"),
  },
  {
    id: "codeblock",
    label: "Code block",
    icon: (color) => <CodeBlockIcon size={17} color={color} />,
    apply: (v, sel) =>
      insertBlock(v, sel, "```python\n", "\n```", "# code here"),
  },
  {
    id: "math",
    label: "LaTeX equation",
    icon: (color) => <FunctionIcon size={17} color={color} />,
    apply: (v, sel) => wrapSelection(v, sel, "$", "$", "x^2 + y^2"),
  },
  {
    id: "bullet",
    label: "Bullet list",
    icon: (color) => <ListBulletsIcon size={17} color={color} />,
    apply: (v, sel) => prefixLine(v, sel, "- ", "List item"),
  },
  {
    id: "numbered",
    label: "Numbered list",
    icon: (color) => <ListNumbersIcon size={17} color={color} />,
    apply: (v, sel) => prefixLine(v, sel, "1. ", "List item"),
  },
  {
    id: "quote",
    label: "Blockquote",
    icon: (color) => <QuotesIcon size={17} color={color} />,
    apply: (v, sel) => prefixLine(v, sel, "> ", "Quoted text"),
  },
  {
    id: "callout",
    label: "Info callout",
    icon: (color) => <InfoIcon size={17} color={color} />,
    apply: (v, sel) =>
      insertBlock(v, sel, ":::info\n", "\n:::", "Callout message"),
  },
  {
    id: "spoiler",
    label: "Spoiler",
    icon: (color) => <EyeSlashIcon size={17} color={color} />,
    apply: (v, sel) => prefixLine(v, sel, ">! ", "Hidden text"),
  },
];

const ALL_TOOLBAR_ACTIONS: ToolbarAction[] = [
  ...MINOR_TOOLBAR_ACTIONS,
  ...MAJOR_TOOLBAR_ACTIONS,
];

export function resolveEditorTabSwitch(
  nextTab: EditorTab,
  editorMode: EditorMode,
  value: string,
): { nextMode: EditorMode; nextValue: string } | null {
  if (nextTab === "xml" && editorMode === "markdown") {
    const converted = value.trim()
      ? markdownToEdXml(value)
      : '<document version="2.0"><paragraph></paragraph></document>';
    return { nextMode: "xml", nextValue: converted };
  }
  if (nextTab === "write" && editorMode === "xml") {
    return { nextMode: "markdown", nextValue: edXmlToMarkdown(value) };
  }
  return null;
}

export interface RichContentToolbarProps {
  activeTab: EditorTab;
  editorMode: EditorMode;
  onSelectTab: (tab: EditorTab) => void;
  onToolbarAction: (actionId: string) => void;
  showXmlTab?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  editable?: boolean;
}

export function RichContentToolbar({
  activeTab,
  editorMode,
  onSelectTab,
  onToolbarAction,
  showXmlTab = false,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  editable = true,
}: RichContentToolbarProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const iconColor = isDark ? "#e2e8f0" : "#374151";

  const tabs: { id: EditorTab; label: string }[] = [
    { id: "write", label: "Write" },
    { id: "preview", label: "Preview" },
    ...(showXmlTab ? [{ id: "xml" as const, label: "XML" }] : []),
  ];

  const undoEnabled = editable && activeTab !== "preview" && canUndo;
  const redoEnabled = editable && activeTab !== "preview" && canRedo;

  return (
    <View className="border-y border-gray-200 bg-gray-50 dark:border-neutral-800 dark:bg-neutral-950">
      {/* Mode switcher + Undo/Redo row */}
      <View className="flex-row items-center justify-between px-3 py-1.5">
        <View className="flex-row items-center gap-x-1.5">
          {tabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <Pressable
                key={tab.id}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => onSelectTab(tab.id)}
                className={`flex-row items-center gap-x-1 rounded-lg border px-2.5 py-1 ${
                  selected
                    ? "border-[#70069e] bg-[#70069e]"
                    : "border-gray-300 bg-white active:bg-gray-100 dark:border-neutral-700 dark:bg-neutral-900 dark:active:bg-neutral-800"
                }`}
              >
                {tab.id === "preview" && (
                  <EyeIcon size={13} color={selected ? "#ffffff" : iconColor} />
                )}
                <Text
                  className={`font-display-semibold text-xs ${
                    selected
                      ? "text-white"
                      : "text-gray-700 dark:text-slate-300"
                  }`}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
          {showXmlTab && editorMode === "xml" && activeTab === "xml" && (
            <Text className="ml-1 font-mono text-[11px] text-gray-500 dark:text-neutral-400">
              v2.0
            </Text>
          )}
        </View>

        {(onUndo || onRedo) && (
          <View className="flex-row items-center gap-x-1.5">
            {onUndo && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Undo"
                accessibilityState={{ disabled: !undoEnabled }}
                disabled={!undoEnabled}
                onPress={onUndo}
                className={`size-8 items-center justify-center rounded-lg border border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950 ${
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
                className={`size-8 items-center justify-center rounded-lg border border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950 ${
                  redoEnabled ? "" : "opacity-35"
                }`}
              >
                <ArrowUUpRightIcon size={16} color={iconColor} />
              </Pressable>
            )}
          </View>
        )}
      </View>

      {/* Outlined formatting buttons: Minor (inline) on row 1, Major (block) on row 2 */}
      {activeTab === "write" && (
        <View className="border-t border-gray-200/80 bg-white/80 dark:border-neutral-800 dark:bg-neutral-950">
          {/* Minor inline formatting row */}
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
            {MINOR_TOOLBAR_ACTIONS.map((action) => (
              <Pressable
                key={action.id}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                disabled={!editable}
                onPress={() => onToolbarAction(action.id)}
                className={`size-9 items-center justify-center rounded-lg border border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950 ${
                  editable ? "" : "opacity-50"
                }`}
              >
                {action.icon(iconColor)}
              </Pressable>
            ))}
          </ScrollView>

          {/* Major block formatting row */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            className="border-t border-gray-100 dark:border-neutral-900"
            contentContainerStyle={{
              paddingHorizontal: 12,
              paddingTop: 4,
              paddingBottom: 6,
              gap: 6,
            }}
          >
            {MAJOR_TOOLBAR_ACTIONS.map((action) => (
              <Pressable
                key={action.id}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                disabled={!editable}
                onPress={() => onToolbarAction(action.id)}
                className={`size-9 items-center justify-center rounded-lg border border-gray-300 bg-white active:border-[#70069e] active:bg-purple-50 dark:border-neutral-600 dark:bg-neutral-900 dark:active:border-purple-400 dark:active:bg-purple-950 ${
                  editable ? "" : "opacity-50"
                }`}
              >
                {action.icon(iconColor)}
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

export interface RichContentEditorProps {
  ref?: React.Ref<RichContentEditorHandle>;
  value: string;
  editorMode: EditorMode;
  onChangeValue: (
    next: string,
    options?: { forceCheckpoint?: boolean },
  ) => void;
  onChangeEditorMode: (nextMode: EditorMode, convertedValue: string) => void;
  activeTab?: EditorTab;
  onSelectTab?: (tab: EditorTab) => void;
  showXmlTab?: boolean;
  hideToolbar?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  placeholder?: string;
  minHeight?: number;
  courseId?: number;
  autoFocus?: boolean;
  editable?: boolean;
}

export default function RichContentEditor({
  ref,
  value,
  editorMode,
  onChangeValue,
  onChangeEditorMode,
  activeTab: controlledTab,
  onSelectTab,
  showXmlTab = false,
  hideToolbar = false,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  placeholder = "Write your message... Markdown formatting is supported.",
  minHeight = 160,
  courseId,
  autoFocus = false,
  editable = true,
}: RichContentEditorProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const [uncontrolledTab, setUncontrolledTab] = useState<EditorTab>(
    showXmlTab && editorMode === "xml" ? "xml" : "write",
  );
  const activeTab = controlledTab ?? uncontrolledTab;

  const selectionRef = useRef<Selection>({
    start: value.length,
    end: value.length,
  });
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const handleSelectTab = (tab: EditorTab) => {
    if (tab === activeTab) return;
    if (onSelectTab) {
      onSelectTab(tab);
      return;
    }
    const resolved = resolveEditorTabSwitch(tab, editorMode, value);
    if (resolved) {
      onChangeEditorMode(resolved.nextMode, resolved.nextValue);
    }
    setUncontrolledTab(tab);
  };

  const handleSelectionChange = (event: TextInputSelectionChangeEvent) => {
    selectionRef.current = event.nativeEvent.selection;
  };

  const applyToolbarAction = (actionId: string) => {
    if (!editable) return;
    const action = ALL_TOOLBAR_ACTIONS.find((item) => item.id === actionId);
    if (!action) return;
    const currentSelection = selectionRef.current;
    const clamped: Selection = {
      start: Math.min(Math.max(currentSelection.start, 0), value.length),
      end: Math.min(Math.max(currentSelection.end, 0), value.length),
    };
    const { nextValue, nextSelection } = action.apply(value, clamped);
    selectionRef.current = nextSelection;
    onChangeValue(nextValue, { forceCheckpoint: true });
    inputRef.current?.focus();
  };

  useImperativeHandle(ref, () => ({
    applyToolbarAction,
    focus: () => inputRef.current?.focus(),
  }));

  const previewXml = useMemo(() => {
    if (activeTab !== "preview") return null;
    if (!value.trim()) return null;
    const xml = editorMode === "xml" ? value : markdownToEdXml(value);
    return {
      xml,
      valid: editorMode === "xml" ? isValidEdXml(value) : true,
      ast: parseEdXmlToAst(xml),
    };
  }, [activeTab, editorMode, value]);

  return (
    <View className="overflow-hidden rounded-xl border border-gray-300 bg-white dark:border-neutral-700 dark:bg-neutral-900">
      {!hideToolbar && (
        <RichContentToolbar
          activeTab={activeTab}
          editorMode={editorMode}
          onSelectTab={handleSelectTab}
          onToolbarAction={applyToolbarAction}
          showXmlTab={showXmlTab}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={onUndo}
          onRedo={onRedo}
          editable={editable}
        />
      )}

      {/* Body area */}
      {activeTab === "preview" ? (
        <View className="p-3" style={{ minHeight }}>
          {!previewXml ? (
            <Text className="font-display text-sm text-gray-400 italic dark:text-neutral-500">
              Nothing to preview yet.
            </Text>
          ) : !previewXml.valid || !previewXml.ast ? (
            <Text className="font-display text-sm text-red-600 dark:text-red-400">
              Invalid Ed XML. Wrap your document in &lt;document
              version="2.0"&gt;...&lt;/document&gt;.
            </Text>
          ) : (
            renderXmlNode(previewXml.ast, "editor-preview", 1, { courseId })
          )}
        </View>
      ) : (
        <TextInput
          ref={inputRef}
          multiline
          scrollEnabled={false}
          textAlignVertical="top"
          autoFocus={autoFocus}
          editable={editable}
          value={value}
          onChangeText={(next) => onChangeValue(next)}
          onSelectionChange={handleSelectionChange}
          placeholder={
            activeTab === "xml"
              ? '<document version="2.0"><paragraph>...</paragraph></document>'
              : placeholder
          }
          placeholderTextColor={isDark ? "#737373" : "#9ca3af"}
          autoCapitalize={activeTab === "xml" ? "none" : "sentences"}
          autoCorrect={activeTab !== "xml"}
          className={
            activeTab === "xml"
              ? "p-3 font-mono text-xs text-gray-900 dark:text-slate-100"
              : "font-display p-3 text-base text-gray-900 dark:text-slate-100"
          }
          style={{ minHeight }}
        />
      )}
    </View>
  );
}
