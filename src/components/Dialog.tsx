import { cn } from "cn";
import { XIcon } from "phosphor-react-native";
import type React from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useUniwind } from "uniwind";
import {
  ComposerOverlayPortal,
  useComposerOverlay,
} from "@/src/components/composer/ComposerOverlayContext";

export type DialogVariant = "default" | "destructive";

export type DialogButtonVariant =
  | "primary"
  | "secondary"
  | "destructive"
  | "destructive-ghost"
  | "success";

export interface DialogProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  variant?: DialogVariant;
  showCloseButton?: boolean;
  closeLabel?: string;
  dismissOnBackdropPress?: boolean;
  size?: "sm" | "md";
  cardClassName?: string;
  footer?: React.ReactNode;
  children?: React.ReactNode;
}

export function Dialog({
  visible,
  onClose,
  title,
  description,
  variant = "default",
  showCloseButton = true,
  closeLabel,
  dismissOnBackdropPress = true,
  size = "md",
  cardClassName,
  footer,
  children,
}: DialogProps) {
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const isDestructive = variant === "destructive";
  const closeIconColor = isDark ? "#cbd5e1" : "#475569";
  const composerOverlay = useComposerOverlay();

  const content = (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 items-center justify-center bg-black/50 px-5"
    >
      <Pressable
        accessible={false}
        style={StyleSheet.absoluteFill}
        onPress={dismissOnBackdropPress ? onClose : undefined}
      />

      <View
        className={cn(
          "w-full rounded-2xl border bg-white p-4 dark:bg-neutral-900",
          size === "sm" ? "max-w-sm" : "max-w-md",
          isDestructive
            ? "border-red-200 dark:border-red-900/70"
            : "border-neutral-200 dark:border-neutral-800",
          cardClassName,
        )}
        style={{
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 8 },
          shadowOpacity: isDark ? 0.45 : 0.16,
          shadowRadius: 16,
          elevation: 10,
        }}
      >
        {/* Header */}
        <View className="mb-3 flex-row items-center justify-between gap-x-2">
          <Text
            className={cn(
              "font-display-bold min-w-0 flex-1 text-base",
              isDestructive
                ? "text-red-700 dark:text-red-400"
                : "text-neutral-900 dark:text-slate-100",
            )}
          >
            {title}
          </Text>

          {showCloseButton && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={closeLabel ?? `Close ${title}`}
              hitSlop={8}
              onPress={onClose}
              className="shrink-0 rounded-lg p-1 active:bg-neutral-100 dark:active:bg-neutral-800"
            >
              <XIcon size={18} color={closeIconColor} weight="bold" />
            </Pressable>
          )}
        </View>

        {description ? (
          <Text
            className={cn(
              "font-display text-sm leading-5 text-neutral-600 dark:text-neutral-300",
              children ? "mb-3" : "",
            )}
          >
            {description}
          </Text>
        ) : null}

        {children}

        {footer ? <View className="mt-4">{footer}</View> : null}
      </View>
    </KeyboardAvoidingView>
  );

  if (composerOverlay !== null) {
    if (!visible) return null;
    return (
      <ComposerOverlayPortal onDismiss={onClose}>
        {content}
      </ComposerOverlayPortal>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      {content}
    </Modal>
  );
}

export interface DialogButtonProps {
  label: string;
  onPress: () => void;
  variant?: DialogButtonVariant;
  icon?: React.ReactNode;
  fullWidth?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
}

export function DialogButton({
  label,
  onPress,
  variant = "secondary",
  icon,
  fullWidth = false,
  disabled = false,
  accessibilityLabel,
}: DialogButtonProps) {
  const containerClass = (() => {
    switch (variant) {
      case "primary":
        return "bg-[#70069e] active:bg-purple-900";
      case "destructive":
        return "bg-red-600 active:bg-red-700";
      case "destructive-ghost":
        return "px-2.5 py-2 active:bg-red-50 dark:active:bg-red-950/60";
      case "success":
        return "border border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/50";
      default:
        return "border border-neutral-300 bg-white active:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800/70 dark:active:bg-neutral-800";
    }
  })();

  const labelClass = (() => {
    switch (variant) {
      case "primary":
      case "destructive":
        return "text-white";
      case "destructive-ghost":
        return "text-red-600 dark:text-red-400";
      case "success":
        return "text-emerald-700 dark:text-emerald-400";
      default:
        return "text-neutral-700 dark:text-slate-200";
    }
  })();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={cn(
        "flex-row items-center justify-center gap-x-1.5 rounded-xl px-4 py-2.5",
        containerClass,
        fullWidth && "flex-1",
        disabled && "opacity-50",
      )}
    >
      {icon}
      <Text
        className={cn(
          "font-display-semibold text-center text-sm leading-4",
          labelClass,
        )}
        style={{ includeFontPadding: false }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export interface ConfirmDialogConfig {
  title: string;
  message?: string;
  variant?: DialogVariant;
  confirmLabel?: string;
  /** Pass null to hide the cancel button (single-button alert) */
  cancelLabel?: string | null;
  onConfirm?: () => void;
  onCancel?: () => void;
  dismissOnBackdropPress?: boolean;
}

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message?: string;
  variant?: DialogVariant;
  confirmLabel?: string;
  /** Pass null to hide the cancel button (single-button alert) */
  cancelLabel?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  dismissOnBackdropPress?: boolean;
}

export function ConfirmDialog({
  visible,
  title,
  message,
  variant = "default",
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
  dismissOnBackdropPress = true,
}: ConfirmDialogProps) {
  return (
    <Dialog
      visible={visible}
      onClose={onCancel}
      title={title}
      description={message}
      variant={variant}
      size="sm"
      dismissOnBackdropPress={dismissOnBackdropPress}
      footer={
        <View className="flex-row items-center justify-end gap-x-2">
          {cancelLabel !== null && (
            <DialogButton
              label={cancelLabel}
              variant="secondary"
              onPress={onCancel}
            />
          )}
          <DialogButton
            label={confirmLabel}
            variant={variant === "destructive" ? "destructive" : "primary"}
            onPress={onConfirm}
          />
        </View>
      }
    />
  );
}
