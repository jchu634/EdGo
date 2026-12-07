import type { Effect } from "effect";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ConfirmDialogConfig } from "@/src/components/Dialog";
import type { RichContentEditorHandle } from "@/src/components/editor/types";
import { hasMeaningfulContent } from "@/src/lib/document/markdownToXml";
import { type Draft, deleteDraft, saveDraft } from "@/src/lib/drafts";
import type { EdApiClient } from "@/src/lib/effect/edApiClient";
import type { AppError } from "@/src/lib/effect/errors";
import { useAppRuntime } from "@/src/lib/effect/runtime";
import type { SessionService } from "@/src/lib/effect/session";
import {
  DEFAULT_NETWORK_RETRIES,
  submitWithDraftFallbackEffect,
} from "@/src/lib/mutations";
import { sendSubmissionFailedNotification } from "@/src/lib/notifications";
import { useDialog } from "@/src/providers/modalProvider";
import { useNetwork } from "@/src/providers/networkProvider";

export const DRAFT_AUTOSAVE_DEBOUNCE_MS = 350;

export type ComposerPhase =
  | { status: "idle" }
  | { status: "confirming"; dialog: ConfirmDialogConfig }
  | { status: "submitting" }
  | { status: "retrying"; attempt: number }
  | { status: "succeeded" }
  | { status: "returned_to_drafts" }
  | { status: "error"; message: string };

export interface ComposerSessionInit {
  initialBody: string;
  restoredFromDraft: boolean;
  draftSavedAt: number | null;
  hasBodyDiff: boolean;
}

export interface ComposerSubmissionSpec<TResult> {
  effect: Effect.Effect<TResult, AppError, EdApiClient | SessionService>;
  actionLabel: string;
  threadNumber?: number;
  onSucceeded: (result: TResult) => Promise<void> | void;
}

export interface UseComposerControllerOptions<TResult> {
  visible: boolean;
  /** Stable identifier for the current editing target; unchanged across background refreshes. */
  sessionIdentity: string | null;
  courseId: number;
  draftKey: string | null;
  /** Encoded metadata fields whose changes should trigger debounced autosave and clear errors. */
  metadataAutosaveKey: string;
  /** Initial session values computed once on mount (pure, no setState). */
  initialSession: ComposerSessionInit;
  /** Runs inside an effect when the modal reopens or switches target. */
  onReopenSession: () => ComposerSessionInit;
  /** Pure check whether the current body differs from original (edit mode). */
  computeBodyDiff: (body: string) => boolean;
  /** Pure check whether the composer currently has saveable changes (metadata or body). */
  hasChanges: (body: string) => boolean;
  /** Single source of truth for constructing the persisted draft snapshot. */
  buildDraftSnapshot: (body: string, now: number) => Draft | null;
  /** Validation before submit; return an error message or null if valid. */
  validate: (body: string) => string | null;
  /** Confirmation dialog shown before submitting. */
  buildConfirmDialog: (body: string) => Omit<ConfirmDialogConfig, "onConfirm">;
  /** Builds the Effect mutation and post-success handler. */
  buildSubmission: (body: string) => ComposerSubmissionSpec<TResult> | null;
  onClose: () => void;
}

export interface ComposerController {
  openSessionId: number;
  initialBody: string;
  phase: ComposerPhase;
  submitting: boolean;
  retryAttempt: number | null;
  errorMessage: string | null;
  isOnline: boolean;
  restoredFromDraft: boolean;
  draftSaved: boolean;
  hasBodyContent: boolean;
  hasBodyDiff: boolean;
  activeDialog: ConfirmDialogConfig | null;
  editorRef: React.RefObject<RichContentEditorHandle | null>;
  handleBodyChange: (nextBody: string) => void;
  flushDraftAndClose: () => void;
  requestDiscardDraft: () => void;
  requestSubmit: () => void;
  handleDialogConfirm: () => void;
  handleDialogCancel: () => void;
  clearError: () => void;
  getCurrentBody: () => string;
}

export function useComposerController<TResult>(
  options: UseComposerControllerOptions<TResult>,
): ComposerController {
  const { visible, sessionIdentity, courseId, draftKey, metadataAutosaveKey } =
    options;
  const runtime = useAppRuntime();
  const { isOnline } = useNetwork();
  const { showDialog } = useDialog();

  const [openSessionId, setOpenSessionId] = useState(1);
  const [initialBody, setInitialBody] = useState(
    options.initialSession.initialBody,
  );
  const [phase, setPhase] = useState<ComposerPhase>({ status: "idle" });
  const [modalDialog, setModalDialog] = useState<ConfirmDialogConfig | null>(
    null,
  );
  const [restoredFromDraft, setRestoredFromDraft] = useState(
    options.initialSession.restoredFromDraft,
  );
  const [draftSaved, setDraftSaved] = useState(
    options.initialSession.draftSavedAt !== null,
  );
  const [hasBodyContent, setHasBodyContent] = useState(() =>
    hasMeaningfulContent(options.initialSession.initialBody, "markdown"),
  );
  const [hasBodyDiff, setHasBodyDiff] = useState(
    options.initialSession.hasBodyDiff,
  );

  const editorRef = useRef<RichContentEditorHandle | null>(null);
  const bodyRef = useRef(options.initialSession.initialBody);
  const activeSessionIdentityRef = useRef<string | null>(
    visible ? sessionIdentity : null,
  );
  const finalizedRef = useRef(false);
  const mountedRef = useRef(true);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const phaseRef = useRef<ComposerPhase>(phase);
  const lastMetadataKeyRef = useRef(metadataAutosaveKey);

  const callbacksRef = useRef({
    onReopenSession: options.onReopenSession,
    computeBodyDiff: options.computeBodyDiff,
    hasChanges: options.hasChanges,
    buildDraftSnapshot: options.buildDraftSnapshot,
    validate: options.validate,
    buildConfirmDialog: options.buildConfirmDialog,
    buildSubmission: options.buildSubmission,
    onClose: options.onClose,
    draftKey,
    courseId,
    isOnline,
    visible,
  });

  useEffect(() => {
    callbacksRef.current = {
      onReopenSession: options.onReopenSession,
      computeBodyDiff: options.computeBodyDiff,
      hasChanges: options.hasChanges,
      buildDraftSnapshot: options.buildDraftSnapshot,
      validate: options.validate,
      buildConfirmDialog: options.buildConfirmDialog,
      buildSubmission: options.buildSubmission,
      onClose: options.onClose,
      draftKey,
      courseId,
      isOnline,
      visible,
    };
  });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const clearAutosaveTimer = useCallback(() => {
    if (autosaveTimerRef.current !== null) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearAutosaveTimer();
    };
  }, [clearAutosaveTimer]);

  const getCurrentBody = useCallback(
    () => editorRef.current?.getMarkdown() ?? bodyRef.current,
    [],
  );

  const scheduleAutosave = useCallback(() => {
    clearAutosaveTimer();
    if (
      !callbacksRef.current.visible ||
      !callbacksRef.current.draftKey ||
      finalizedRef.current
    ) {
      return;
    }

    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null;
      if (finalizedRef.current || !mountedRef.current) return;
      const key = callbacksRef.current.draftKey;
      if (!key) return;
      const currentBody = editorRef.current?.getMarkdown() ?? bodyRef.current;
      if (!callbacksRef.current.hasChanges(currentBody)) {
        deleteDraft(key);
        setDraftSaved((prev) => (prev ? false : prev));
        return;
      }
      const snapshot = callbacksRef.current.buildDraftSnapshot(
        currentBody,
        Date.now(),
      );
      if (snapshot) {
        saveDraft(snapshot);
        setDraftSaved((prev) => (prev ? prev : true));
      }
    }, DRAFT_AUTOSAVE_DEBOUNCE_MS);
  }, [clearAutosaveTimer]);

  // Session-keyed initialization: runs only when modal opens or switches target,
  // never on background thread/course refreshes for the same target.
  useEffect(() => {
    if (!visible || sessionIdentity === null) {
      clearAutosaveTimer();
      activeSessionIdentityRef.current = null;
      return;
    }

    if (activeSessionIdentityRef.current === sessionIdentity) {
      return;
    }

    clearAutosaveTimer();
    activeSessionIdentityRef.current = sessionIdentity;
    finalizedRef.current = false;

    const next = callbacksRef.current.onReopenSession();
    bodyRef.current = next.initialBody;
    setInitialBody(next.initialBody);
    setRestoredFromDraft(next.restoredFromDraft);
    setDraftSaved(next.draftSavedAt !== null);
    setHasBodyContent(hasMeaningfulContent(next.initialBody, "markdown"));
    setHasBodyDiff(next.hasBodyDiff);
    setPhase({ status: "idle" });
    setModalDialog(null);
    setOpenSessionId((id) => id + 1);
  }, [visible, sessionIdentity, clearAutosaveTimer]);

  // Schedule debounced autosave when metadata fields (title, category, switches) change
  useEffect(() => {
    if (metadataAutosaveKey === lastMetadataKeyRef.current) return;
    lastMetadataKeyRef.current = metadataAutosaveKey;
    if (!visible || activeSessionIdentityRef.current === null) return;
    scheduleAutosave();
  }, [metadataAutosaveKey, visible, scheduleAutosave]);

  const clearError = useCallback(() => {
    if (phaseRef.current.status === "error") {
      setPhase({ status: "idle" });
    }
  }, []);

  const handleBodyChange = useCallback(
    (nextBody: string) => {
      bodyRef.current = nextBody;
      scheduleAutosave();

      const nextHasContent = hasMeaningfulContent(nextBody, "markdown");
      setHasBodyContent((prev) =>
        prev === nextHasContent ? prev : nextHasContent,
      );

      const nextHasDiff = callbacksRef.current.computeBodyDiff(nextBody);
      setHasBodyDiff((prev) => (prev === nextHasDiff ? prev : nextHasDiff));

      if (phaseRef.current.status === "error") {
        setPhase({ status: "idle" });
      }
    },
    [scheduleAutosave],
  );

  const flushDraftAndClose = useCallback(() => {
    clearAutosaveTimer();
    const key = callbacksRef.current.draftKey;
    if (key && !finalizedRef.current) {
      const currentBody = getCurrentBody();
      if (callbacksRef.current.hasChanges(currentBody)) {
        const snapshot = callbacksRef.current.buildDraftSnapshot(
          currentBody,
          Date.now(),
        );
        if (snapshot) {
          saveDraft(snapshot);
        }
      }
    }
    callbacksRef.current.onClose();
  }, [clearAutosaveTimer, getCurrentBody]);

  const requestDiscardDraft = useCallback(() => {
    const key = callbacksRef.current.draftKey;
    if (!key) {
      callbacksRef.current.onClose();
      return;
    }
    const currentBody = getCurrentBody();
    if (!callbacksRef.current.hasChanges(currentBody) && !restoredFromDraft) {
      clearAutosaveTimer();
      deleteDraft(key);
      callbacksRef.current.onClose();
      return;
    }
    setModalDialog({
      title: "Discard draft?",
      message: "Your unsaved changes will be permanently deleted.",
      variant: "destructive",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
      onConfirm: () => {
        clearAutosaveTimer();
        finalizedRef.current = true;
        deleteDraft(key);
        callbacksRef.current.onClose();
      },
    });
  }, [clearAutosaveTimer, getCurrentBody, restoredFromDraft]);

  const executeSubmit = useCallback(
    async (bodySnapshot: string) => {
      if (
        phaseRef.current.status === "submitting" ||
        phaseRef.current.status === "retrying"
      ) {
        return;
      }
      const key = callbacksRef.current.draftKey;
      const draftSnapshot = callbacksRef.current.buildDraftSnapshot(
        bodySnapshot,
        Date.now(),
      );
      const spec = callbacksRef.current.buildSubmission(bodySnapshot);
      if (!key || !draftSnapshot || !spec) return;

      clearAutosaveTimer();
      setPhase({ status: "submitting" });

      try {
        const outcome = await runtime.runPromise(
          submitWithDraftFallbackEffect(spec.effect, {
            draft: draftSnapshot,
            maxRetries: DEFAULT_NETWORK_RETRIES,
            onRetry: (attempt) => {
              if (mountedRef.current) {
                setPhase({ status: "retrying", attempt });
              }
            },
            onNetworkFailure: async () => {
              const notified = await sendSubmissionFailedNotification({
                actionLabel: spec.actionLabel,
                courseId: callbacksRef.current.courseId,
                threadNumber: spec.threadNumber,
                draftKey: key,
              });
              if (!notified) {
                const failureTitle = `Failed to send ${spec.actionLabel}`;
                const failureMessage =
                  "Network failed after 3 retries. Your message has been returned to drafts.";
                if (mountedRef.current) {
                  await new Promise<void>((resolve) => {
                    setModalDialog({
                      title: failureTitle,
                      message: failureMessage,
                      variant: "destructive",
                      confirmLabel: "OK",
                      cancelLabel: null,
                      onConfirm: resolve,
                      onCancel: resolve,
                    });
                  });
                } else {
                  showDialog({
                    title: failureTitle,
                    message: failureMessage,
                    variant: "destructive",
                    confirmLabel: "OK",
                    cancelLabel: null,
                  });
                }
              }
            },
          }),
        );

        if (outcome.status === "succeeded") {
          await spec.onSucceeded(outcome.result);
          finalizedRef.current = true;
          if (mountedRef.current) {
            setPhase({ status: "succeeded" });
          }
        } else if (outcome.status === "returned_to_drafts") {
          finalizedRef.current = true;
          if (mountedRef.current) {
            setPhase({ status: "returned_to_drafts" });
            callbacksRef.current.onClose();
          }
        } else if (mountedRef.current) {
          const msg =
            outcome.error instanceof Error
              ? outcome.error.message
              : "Something went wrong. Try again.";
          setPhase({ status: "error", message: msg });
        }
      } catch (err) {
        if (mountedRef.current) {
          const msg =
            err instanceof Error
              ? err.message
              : "Something went wrong. Try again.";
          setPhase({ status: "error", message: msg });
        }
      }
    },
    [clearAutosaveTimer, runtime, showDialog],
  );

  const requestSubmit = useCallback(() => {
    if (!callbacksRef.current.draftKey) return;
    const currentBody = getCurrentBody();
    bodyRef.current = currentBody;

    const validationError = callbacksRef.current.validate(currentBody);
    if (validationError) {
      setPhase({ status: "error", message: validationError });
      return;
    }

    if (!callbacksRef.current.isOnline) {
      setPhase({
        status: "error",
        message:
          "You're offline. Your draft has been saved locally and can be submitted once you reconnect.",
      });
      return;
    }

    const confirmConfig = callbacksRef.current.buildConfirmDialog(currentBody);
    setPhase({
      status: "confirming",
      dialog: {
        ...confirmConfig,
        onConfirm: () => {
          void executeSubmit(currentBody);
        },
      },
    });
  }, [executeSubmit, getCurrentBody]);

  const activeDialog =
    modalDialog ?? (phase.status === "confirming" ? phase.dialog : null);

  const handleDialogConfirm = useCallback(() => {
    if (modalDialog) {
      const current = modalDialog;
      setModalDialog(null);
      current.onConfirm?.();
      return;
    }
    if (phaseRef.current.status === "confirming") {
      const current = phaseRef.current.dialog;
      setPhase({ status: "idle" });
      current.onConfirm?.();
    }
  }, [modalDialog]);

  const handleDialogCancel = useCallback(() => {
    if (modalDialog) {
      const current = modalDialog;
      setModalDialog(null);
      if (current.onCancel) {
        current.onCancel();
      } else if (current.cancelLabel === null) {
        current.onConfirm?.();
      }
      return;
    }
    if (phaseRef.current.status === "confirming") {
      const current = phaseRef.current.dialog;
      setPhase({ status: "idle" });
      if (current.onCancel) {
        current.onCancel();
      } else if (current.cancelLabel === null) {
        current.onConfirm?.();
      }
    }
  }, [modalDialog]);

  const submitting =
    phase.status === "submitting" || phase.status === "retrying";
  const retryAttempt = phase.status === "retrying" ? phase.attempt : null;
  const errorMessage = phase.status === "error" ? phase.message : null;

  return {
    openSessionId,
    initialBody,
    phase,
    submitting,
    retryAttempt,
    errorMessage,
    isOnline,
    restoredFromDraft,
    draftSaved,
    hasBodyContent,
    hasBodyDiff,
    activeDialog,
    editorRef,
    handleBodyChange,
    flushDraftAndClose,
    requestDiscardDraft,
    requestSubmit,
    handleDialogConfirm,
    handleDialogCancel,
    clearError,
    getCurrentBody,
  };
}
