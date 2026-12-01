import {
  FileTextIcon,
  NotePencilIcon,
  TrashIcon,
  XIcon,
} from "phosphor-react-native";
import { useRef, useState } from "react";
import { FlatList, Modal, Platform, Pressable, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUniwind } from "uniwind";
import {
  ConfirmDialog,
  type ConfirmDialogConfig,
} from "@/src/components/Dialog";
import { clearCourseDrafts, type Draft, deleteDraft } from "@/src/lib/drafts";
import { edXmlToPlaintext } from "@/src/lib/edDocument";

interface DraftsModalProps {
  visible: boolean;
  courseId: number;
  drafts: Draft[];
  onClose: () => void;
  onSelectDraft: (draft: Draft) => void;
  onNewThread: () => void;
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString();
}

function getDraftMeta(draft: Draft): {
  badge: string;
  badgeClass: string;
  badgeTextClass: string;
  title: string;
  snippet: string;
} {
  const rawBody =
    draft.editorMode === "xml" ? edXmlToPlaintext(draft.body) : draft.body;
  const snippet = rawBody.replace(/\s+/g, " ").trim();

  switch (draft.kind) {
    case "new-thread": {
      const label =
        draft.threadType === "question"
          ? "New Question"
          : draft.threadType === "announcement"
            ? "New Announcement"
            : "New Post";
      return {
        badge: label,
        badgeClass: "bg-purple-100 dark:bg-purple-950",
        badgeTextClass: "text-purple-800 dark:text-purple-200",
        title: draft.title.trim() || "(Untitled thread)",
        snippet,
      };
    }
    case "edit-thread":
      return {
        badge: `Edit #${draft.threadNumber}`,
        badgeClass: "bg-blue-100 dark:bg-blue-950",
        badgeTextClass: "text-blue-800 dark:text-blue-200",
        title: draft.title.trim() || `Thread #${draft.threadNumber}`,
        snippet,
      };
    case "new-comment": {
      const isReply = draft.parentCommentId !== null;
      const isAnswer = !isReply && draft.commentType === "answer";
      return {
        badge: isAnswer
          ? `Answer on #${draft.threadNumber}`
          : isReply
            ? `Reply on #${draft.threadNumber}`
            : `Comment on #${draft.threadNumber}`,
        badgeClass: isAnswer
          ? "bg-green-100 dark:bg-green-950"
          : "bg-amber-100 dark:bg-amber-950",
        badgeTextClass: isAnswer
          ? "text-green-800 dark:text-green-200"
          : "text-amber-800 dark:text-amber-200",
        title: draft.threadTitle || `Thread #${draft.threadNumber}`,
        snippet,
      };
    }
    case "edit-comment":
      return {
        badge:
          draft.commentType === "answer"
            ? `Edit Answer on #${draft.threadNumber}`
            : `Edit Comment on #${draft.threadNumber}`,
        badgeClass: "bg-blue-100 dark:bg-blue-950",
        badgeTextClass: "text-blue-800 dark:text-blue-200",
        title: draft.threadTitle || `Thread #${draft.threadNumber}`,
        snippet,
      };
  }
}

function SwipeableDraftRow({
  draft,
  onSelect,
  onRequestDelete,
}: {
  draft: Draft;
  onSelect: (draft: Draft) => void;
  onRequestDelete: (draft: Draft, onReset: () => void) => void;
}) {
  const swipeableRef = useRef<SwipeableMethods>(null);
  const confirmingRef = useRef(false);
  const meta = getDraftMeta(draft);

  const confirmDelete = () => {
    if (confirmingRef.current) return;
    confirmingRef.current = true;
    onRequestDelete(draft, () => {
      confirmingRef.current = false;
      swipeableRef.current?.close();
    });
  };

  return (
    <ReanimatedSwipeable
      ref={swipeableRef}
      friction={2}
      rightThreshold={56}
      overshootRight={false}
      onSwipeableOpen={confirmDelete}
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Delete draft"
          onPress={confirmDelete}
          className="ml-2 w-24 items-center justify-center gap-y-1 rounded-2xl bg-red-600 active:bg-red-700"
        >
          <TrashIcon size={20} color="white" weight="bold" />
          <Text className="font-display-semibold text-xs text-white">
            Delete
          </Text>
        </Pressable>
      )}
    >
      <Pressable
        onPress={() => onSelect(draft)}
        className="rounded-2xl border border-gray-200 bg-gray-50 p-3.5 active:bg-gray-100 dark:border-neutral-800 dark:bg-neutral-900 dark:active:bg-neutral-800"
      >
        <View className="mb-1.5 flex-row items-center gap-x-2">
          <View className={`rounded-full px-2 py-0.5 ${meta.badgeClass}`}>
            <Text
              className={`font-display-semibold text-[11px] ${meta.badgeTextClass}`}
            >
              {meta.badge}
            </Text>
          </View>
          <Text className="font-display text-xs text-gray-400 dark:text-neutral-500">
            {formatRelativeTime(draft.updatedAt)}
          </Text>
        </View>
        <Text
          numberOfLines={1}
          className="font-display-bold text-base text-gray-900 dark:text-slate-100"
        >
          {meta.title}
        </Text>
        {meta.snippet.length > 0 && (
          <Text
            numberOfLines={2}
            className="font-display mt-0.5 text-sm text-gray-600 dark:text-neutral-400"
          >
            {meta.snippet}
          </Text>
        )}
      </Pressable>
    </ReanimatedSwipeable>
  );
}

export default function DraftsModal({
  visible,
  courseId,
  drafts,
  onClose,
  onSelectDraft,
  onNewThread,
}: DraftsModalProps) {
  const insets = useSafeAreaInsets();
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const iconColor = isDark ? "#f1f5f9" : "#111827";
  const [confirmDialog, setConfirmDialog] =
    useState<ConfirmDialogConfig | null>(null);

  const handleRequestDeleteDraft = (draft: Draft, onReset: () => void) => {
    setConfirmDialog({
      title: "Delete draft?",
      message: "This draft will be permanently removed.",
      variant: "destructive",
      confirmLabel: "Delete",
      cancelLabel: "Cancel",
      onCancel: onReset,
      onConfirm: () => {
        onReset();
        deleteDraft(draft.key);
      },
    });
  };

  const handleClearAll = () => {
    setConfirmDialog({
      title: "Clear all drafts?",
      message: `Delete all ${drafts.length} saved drafts in this course?`,
      variant: "destructive",
      confirmLabel: "Clear All",
      cancelLabel: "Cancel",
      onConfirm: () => clearCourseDrafts(courseId),
    });
  };

  const handleDialogConfirm = () => {
    const current = confirmDialog;
    setConfirmDialog(null);
    current?.onConfirm?.();
  };

  const handleDialogCancel = () => {
    const current = confirmDialog;
    setConfirmDialog(null);
    current?.onCancel?.();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={Platform.OS === "ios" ? "pageSheet" : "fullScreen"}
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View
          className="flex-1 bg-white dark:bg-black"
          style={{
            paddingTop: Platform.OS === "android" ? insets.top : 0,
            paddingBottom: insets.bottom,
          }}
        >
          {/* Header */}
          <View className="flex-row items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-neutral-800">
            <View className="flex-row items-center gap-x-2">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close drafts"
                hitSlop={8}
                onPress={onClose}
                className="rounded-lg p-1.5 active:bg-gray-100 dark:active:bg-neutral-800"
              >
                <XIcon size={22} color={iconColor} />
              </Pressable>
              <Text className="font-display-bold text-lg text-gray-900 dark:text-slate-100">
                Drafts ({drafts.length})
              </Text>
            </View>

            <View className="flex-row items-center gap-x-2">
              {drafts.length > 0 && (
                <Pressable
                  onPress={handleClearAll}
                  className="rounded-lg px-2.5 py-1.5 active:bg-red-100 dark:active:bg-red-950"
                >
                  <Text className="font-display-semibold text-xs text-red-600 dark:text-red-400">
                    Clear all
                  </Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => {
                  onClose();
                  onNewThread();
                }}
                className="flex-row items-center gap-x-1.5 rounded-xl bg-[#70069e] px-3 py-1.5 active:bg-purple-900"
              >
                <NotePencilIcon size={15} color="white" />
                <Text className="font-display-semibold text-xs text-white">
                  New
                </Text>
              </Pressable>
            </View>
          </View>

          {drafts.length === 0 ? (
            <View className="flex-1 items-center justify-center gap-y-2 p-6">
              <FileTextIcon size={40} color="#9ca3af" />
              <Text className="font-display-semibold text-base text-gray-600 dark:text-slate-300">
                No saved drafts
              </Text>
              <Text className="font-display text-center text-sm text-gray-400 dark:text-neutral-500">
                Unfinished posts, edits, answers, and comments save
                automatically here.
              </Text>
            </View>
          ) : (
            <FlatList
              data={drafts}
              keyExtractor={(item) => item.key}
              contentContainerStyle={{ padding: 12, gap: 10 }}
              renderItem={({ item }) => (
                <SwipeableDraftRow
                  draft={item}
                  onSelect={onSelectDraft}
                  onRequestDelete={handleRequestDeleteDraft}
                />
              )}
              ListFooterComponent={
                <Text className="font-display pt-2 text-center text-xs text-gray-400 dark:text-neutral-500">
                  Swipe left on a draft to delete
                </Text>
              }
            />
          )}

          <ConfirmDialog
            visible={confirmDialog !== null}
            title={confirmDialog?.title ?? ""}
            message={confirmDialog?.message}
            variant={confirmDialog?.variant}
            confirmLabel={confirmDialog?.confirmLabel}
            cancelLabel={confirmDialog?.cancelLabel}
            onConfirm={handleDialogConfirm}
            onCancel={handleDialogCancel}
          />
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}
