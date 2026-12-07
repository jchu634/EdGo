import {
  FloppyDiskIcon,
  PaperPlaneTiltIcon,
  TrashIcon,
  WarningCircleIcon,
  XIcon,
} from "phosphor-react-native";
import type React from "react";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUniwind } from "uniwind";
import {
  type ComposerOverlayHostHandle,
  ComposerOverlayProvider,
} from "@/src/components/composer/ComposerOverlayContext";
import type { ComposerController } from "@/src/components/composer/useComposerController";
import { ConfirmDialog } from "@/src/components/Dialog";
import {
  createEditorToolbarBridge,
  type EditorToolbarBridge,
  type RichContentEditorHandle,
} from "@/src/components/editor/types";
import RichContentEditor, {
  RichContentToolbar,
} from "@/src/components/RichContentEditor";
import { DEFAULT_NETWORK_RETRIES } from "@/src/lib/mutations";
import { useCourseLayout } from "@/src/providers/courseLayoutProvider";

interface StickyEditorToolbarProps {
  bridge: EditorToolbarBridge;
  editorRef: React.RefObject<RichContentEditorHandle | null>;
  allowSplitView: boolean;
  editable: boolean;
}

function StickyEditorToolbar({
  bridge,
  editorRef,
  allowSplitView,
  editable,
}: StickyEditorToolbarProps) {
  const snapshot = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot);

  return (
    <RichContentToolbar
      activeFormats={snapshot.activeFormats}
      viewMode={snapshot.viewMode}
      onChangeViewMode={(mode) => editorRef.current?.setViewMode(mode)}
      allowSplitView={allowSplitView}
      canUndo={snapshot.canUndo}
      canRedo={snapshot.canRedo}
      onUndo={() => editorRef.current?.undo()}
      onRedo={() => editorRef.current?.redo()}
      onToolbarAction={(actionId) =>
        editorRef.current?.applyToolbarAction(actionId)
      }
      editable={editable}
    />
  );
}

export interface ComposerSubmitButtonConfig {
  accessibilityLabel: string;
  iconOnly?: boolean;
  label?: string;
  submittingLabel?: string;
  tone?: "purple" | "green";
}

export interface ComposerModalShellProps {
  visible: boolean;
  courseId: number;
  title: string;
  isEdit: boolean;
  showDiscardButton: boolean;
  submitButton: ComposerSubmitButtonConfig;
  controller: ComposerController;
  beforeBanners?: React.ReactNode;
  headerFields?: React.ReactNode;
  footerFields?: React.ReactNode;
  editorPlaceholder?: string;
  editorAutoFocus?: boolean;
  editorMinHeight?: number;
}

export function ComposerModalShell({
  visible,
  courseId,
  title,
  isEdit,
  showDiscardButton,
  submitButton,
  controller,
  beforeBanners,
  headerFields,
  footerFields,
  editorPlaceholder,
  editorAutoFocus = false,
  editorMinHeight,
}: ComposerModalShellProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const { isWide } = useCourseLayout();

  const overlayHostRef = useRef<ComposerOverlayHostHandle>(null);
  const [toolbarBridge] = useState(() =>
    createEditorToolbarBridge(isWide ? "both" : "raw"),
  );

  const handleRequestClose = useCallback(() => {
    if (overlayHostRef.current?.dismissTopOverlay()) {
      return;
    }
    controller.flushDraftAndClose();
  }, [controller]);

  const iconColor = isDark ? "#f1f5f9" : "#111827";
  const {
    submitting,
    retryAttempt,
    errorMessage,
    isOnline,
    draftSaved,
    activeDialog,
  } = controller;

  const submitBgClass =
    submitting || !isOnline
      ? "bg-purple-400"
      : submitButton.tone === "green"
        ? "bg-green-700 active:bg-green-800"
        : "bg-[#70069e] active:bg-purple-900";

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={
        Platform.OS === "ios" && !isWide ? "pageSheet" : "fullScreen"
      }
      onRequestClose={handleRequestClose}
    >
      <ComposerOverlayProvider ref={overlayHostRef}>
        <KeyboardAvoidingView
          className="flex-1 bg-white dark:bg-black"
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={{
            paddingTop: Platform.OS === "android" || isWide ? insets.top : 0,
            paddingBottom: insets.bottom,
            paddingLeft: insets.left,
            paddingRight: insets.right,
          }}
        >
          {/* Header bar */}
          <View className="flex-row items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-neutral-800">
            <View className="flex-1 flex-row items-center gap-x-2 pr-2">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close composer"
                hitSlop={8}
                onPress={controller.flushDraftAndClose}
                className="rounded-lg p-1.5 active:bg-gray-100 dark:active:bg-neutral-800"
              >
                <XIcon size={22} color={iconColor} />
              </Pressable>
              <View className="min-w-0 flex-1">
                <Text
                  numberOfLines={1}
                  className="font-display-bold text-lg text-gray-900 dark:text-slate-100"
                >
                  {title}
                </Text>
                {draftSaved && (
                  <View className="flex-row items-center gap-x-1">
                    <FloppyDiskIcon size={11} color="#16a34a" />
                    <Text className="font-display text-[11px] text-green-600 dark:text-green-400">
                      Draft saved
                    </Text>
                  </View>
                )}
              </View>
            </View>

            <View className="flex-row items-center gap-x-2">
              {showDiscardButton && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Discard draft"
                  onPress={controller.requestDiscardDraft}
                  disabled={submitting}
                  className="rounded-lg p-2 active:bg-red-100 dark:active:bg-red-950"
                >
                  <TrashIcon size={19} color="#ef4444" />
                </Pressable>
              )}
              {submitButton.iconOnly ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={submitButton.accessibilityLabel}
                  onPress={controller.requestSubmit}
                  disabled={submitting || !isOnline}
                  className={`size-10 items-center justify-center rounded-xl ${submitBgClass}`}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="white" />
                  ) : (
                    <PaperPlaneTiltIcon size={18} color="white" weight="fill" />
                  )}
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={submitButton.accessibilityLabel}
                  onPress={controller.requestSubmit}
                  disabled={submitting || !isOnline}
                  className={`flex-row items-center gap-x-1.5 rounded-xl px-3.5 py-2 ${submitBgClass}`}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="white" />
                  ) : (
                    <PaperPlaneTiltIcon size={16} color="white" weight="fill" />
                  )}
                  <Text className="font-display-semibold text-sm text-white">
                    {submitting
                      ? (submitButton.submittingLabel ?? "Sending...")
                      : (submitButton.label ?? "Post")}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>

          <ScrollView
            className="flex-1"
            stickyHeaderIndices={[1]}
            contentContainerStyle={{
              paddingBottom: Math.max(320, Math.round(windowHeight * 0.45)),
            }}
            keyboardShouldPersistTaps="always"
          >
            {/* Child 0: Context, status banners, and composer-specific fields */}
            <View className="gap-y-4 px-4 pt-4 pb-2">
              {beforeBanners}

              {retryAttempt !== null && (
                <View className="flex-row items-center gap-x-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 dark:border-amber-800 dark:bg-amber-950/40">
                  <ActivityIndicator size="small" color="#d97706" />
                  <Text className="font-display flex-1 text-xs text-amber-900 dark:text-amber-200">
                    Network error — retrying ({retryAttempt}/
                    {DEFAULT_NETWORK_RETRIES})...
                  </Text>
                </View>
              )}

              {!isOnline && (
                <View className="flex-row items-center gap-x-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 dark:border-amber-800 dark:bg-amber-950/40">
                  <WarningCircleIcon size={18} color="#d97706" weight="fill" />
                  <Text className="font-display flex-1 text-xs text-amber-900 dark:text-amber-200">
                    Offline — your draft is saved automatically. Reconnect to{" "}
                    {isEdit ? "send changes" : "post"}.
                  </Text>
                </View>
              )}

              {errorMessage && (
                <View className="flex-row items-center gap-x-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2.5 dark:border-red-900 dark:bg-red-950/40">
                  <WarningCircleIcon size={18} color="#dc2626" weight="fill" />
                  <Text className="font-display flex-1 text-xs text-red-800 dark:text-red-200">
                    {errorMessage}
                  </Text>
                </View>
              )}

              {headerFields}
            </View>

            {/* Child 1 (Sticky): Formatting toolbar subscribed directly to editor bridge */}
            <View
              collapsable={false}
              className="bg-white dark:bg-black"
              style={{ zIndex: 10, elevation: 2 }}
            >
              <StickyEditorToolbar
                bridge={toolbarBridge}
                editorRef={controller.editorRef}
                allowSplitView={isWide}
                editable={!submitting}
              />
            </View>

            {/* Child 2: Rich content editor & optional footer fields */}
            <View className="gap-y-4 px-4 pt-3">
              <RichContentEditor
                ref={controller.editorRef}
                initialValue={controller.initialBody}
                sessionKey={controller.openSessionId}
                courseId={courseId}
                initialViewMode={isWide ? "both" : "raw"}
                allowSplitView={isWide}
                toolbarBridge={toolbarBridge}
                hideToolbar
                onDraftChange={controller.handleBodyChange}
                placeholder={editorPlaceholder}
                autoFocus={editorAutoFocus}
                editable={!submitting}
                minHeight={editorMinHeight ?? (isWide ? 340 : 220)}
              />

              {footerFields}
            </View>
          </ScrollView>

          <ConfirmDialog
            visible={activeDialog !== null}
            title={activeDialog?.title ?? ""}
            message={activeDialog?.message}
            variant={activeDialog?.variant}
            confirmLabel={activeDialog?.confirmLabel}
            cancelLabel={activeDialog?.cancelLabel}
            dismissOnBackdropPress={activeDialog?.dismissOnBackdropPress}
            onConfirm={controller.handleDialogConfirm}
            onCancel={controller.handleDialogCancel}
          />
        </KeyboardAvoidingView>
      </ComposerOverlayProvider>
    </Modal>
  );
}
