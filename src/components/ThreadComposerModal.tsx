import { useCallback, useMemo, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { useUniwind } from "uniwind";
import { ComposerModalShell } from "@/src/components/composer/ComposerModalShell";
import {
  ThreadCategoryCascade,
  ThreadEditMetadataBadges,
  ThreadStaffOptions,
  ThreadTypeVisibilityFields,
} from "@/src/components/composer/ThreadComposerFields";
import {
  buildThreadConfirmDialog,
  buildThreadDraftSnapshot,
  buildThreadFormSeed,
  buildThreadSubmitPayload,
  type ThreadFormSeed,
  type ThreadFormValues,
} from "@/src/components/composer/threadComposerModel";
import {
  type ComposerSessionInit,
  useComposerController,
} from "@/src/components/composer/useComposerController";
import {
  edXmlToMarkdown,
  hasMeaningfulContent,
  markdownToEdXml,
} from "@/src/lib/document/markdownToXml";
import {
  makeEditThreadDraftKey,
  makeNewThreadDraftKey,
  type NewThreadDraft,
} from "@/src/lib/drafts";
import { useAppRuntime } from "@/src/lib/effect/runtime";
import {
  editThread,
  type PostThreadResponseThreadT,
  postThread,
  syncCreatedThreadToDb,
  syncEditedThreadToDb,
} from "@/src/lib/mutations";
import { getNormalizedCourseCategories } from "@/src/lib/schema";
import {
  getCachedCourse,
  getCachedCourseRole,
  isStaffRole,
} from "@/src/lib/storage";
import type { ThreadDetail } from "@/src/lib/thread-detail";
import { useCourseLayout } from "@/src/providers/courseLayoutProvider";

type ThreadComposerProps =
  | {
      visible: boolean;
      mode: "create";
      courseId: number;
      initialCategory?: string;
      initialDraft?: NewThreadDraft | null;
      onClose: () => void;
      onSuccess: (thread: PostThreadResponseThreadT) => void;
    }
  | {
      visible: boolean;
      mode: "edit";
      courseId: number;
      existingThread: ThreadDetail;
      onClose: () => void;
      onSuccess: (thread: PostThreadResponseThreadT) => void;
    };

export default function ThreadComposerModal(props: ThreadComposerProps) {
  const { visible, mode, courseId, onClose, onSuccess } = props;
  const { theme } = useUniwind();
  const isDark = theme === "dark";
  const runtime = useAppRuntime();
  const { isWide } = useCourseLayout();

  const course = useMemo(() => getCachedCourse(courseId), [courseId]);
  const courseRole = useMemo(() => getCachedCourseRole(courseId), [courseId]);
  const staff = isStaffRole(courseRole);
  const categories = useMemo(
    () => getNormalizedCourseCategories(course),
    [course],
  );
  const discussionSettings = course?.settings.discussion;
  const privateThreadsOnly = Boolean(discussionSettings?.private_threads_only);
  const allowPrivate =
    discussionSettings?.private !== false || privateThreadsOnly;
  const allowAnonymous = discussionSettings?.anonymous !== false;

  const existingThread = mode === "edit" ? props.existingThread : null;
  const initialCreateDraft =
    mode === "create" ? (props.initialDraft ?? null) : null;
  const initialCategoryProp =
    mode === "create" ? props.initialCategory : undefined;

  const originalMarkdown = useMemo(
    () => (existingThread ? edXmlToMarkdown(existingThread.content) : ""),
    [existingThread],
  );

  const [initialSeed] = useState<ThreadFormSeed>(() =>
    buildThreadFormSeed({
      mode,
      courseId,
      existingThread,
      initialCreateDraft,
      initialCategoryProp,
      originalMarkdown,
      privateThreadsOnly,
      categoryUnselected: Boolean(discussionSettings?.category_unselected),
      categories,
      staff,
    }),
  );

  const [form, setForm] = useState<ThreadFormValues>(() => ({
    draftId: initialSeed.draftId,
    threadType: initialSeed.threadType,
    title: initialSeed.title,
    category: initialSeed.category,
    subcategory: initialSeed.subcategory,
    subsubcategory: initialSeed.subsubcategory,
    isPrivate: initialSeed.isPrivate,
    isAnonymous: initialSeed.isAnonymous,
    isPinned: initialSeed.isPinned,
    isMegathread: initialSeed.isMegathread,
    anonymousComments: initialSeed.anonymousComments,
  }));
  const [openDropdown, setOpenDropdown] = useState<
    "type" | "visibility" | null
  >(null);

  const updateForm = useCallback((patch: Partial<ThreadFormValues>) => {
    setForm((prev) => ({ ...prev, ...patch }));
  }, []);

  const draftKey =
    mode === "edit" && existingThread
      ? makeEditThreadDraftKey(courseId, existingThread.id)
      : makeNewThreadDraftKey(courseId, form.draftId);

  const sessionIdentity = !visible
    ? null
    : mode === "edit" && existingThread
      ? `edit-thread:${courseId}:${existingThread.id}`
      : `new-thread:${courseId}:${initialCreateDraft?.draftId ?? "fresh"}`;

  const hasMetadataDiff = useMemo(() => {
    if (mode !== "edit" || !existingThread) return false;
    return (
      form.title !== existingThread.title ||
      form.category !== existingThread.category ||
      form.subcategory !== existingThread.subcategory ||
      form.subsubcategory !== existingThread.subsubcategory ||
      (staff &&
        (form.isPinned !== existingThread.is_pinned ||
          form.isMegathread !== Boolean(existingThread.is_megathread) ||
          form.anonymousComments !==
            Boolean(existingThread.anonymous_comments)))
    );
  }, [mode, existingThread, form, staff]);

  const onReopenSession = useCallback((): ComposerSessionInit => {
    const seed = buildThreadFormSeed({
      mode,
      courseId,
      existingThread,
      initialCreateDraft,
      initialCategoryProp,
      originalMarkdown,
      privateThreadsOnly,
      categoryUnselected: Boolean(discussionSettings?.category_unselected),
      categories,
      staff,
    });
    setForm({
      draftId: seed.draftId,
      threadType: seed.threadType,
      title: seed.title,
      category: seed.category,
      subcategory: seed.subcategory,
      subsubcategory: seed.subsubcategory,
      isPrivate: seed.isPrivate,
      isAnonymous: seed.isAnonymous,
      isPinned: seed.isPinned,
      isMegathread: seed.isMegathread,
      anonymousComments: seed.anonymousComments,
    });
    setOpenDropdown(null);
    return seed.session;
  }, [
    mode,
    courseId,
    existingThread,
    initialCreateDraft,
    initialCategoryProp,
    originalMarkdown,
    privateThreadsOnly,
    discussionSettings?.category_unselected,
    categories,
    staff,
  ]);

  const metadataAutosaveKey = [
    form.threadType,
    form.title,
    form.category,
    form.subcategory,
    form.subsubcategory,
    form.isPrivate,
    form.isAnonymous,
    form.isPinned,
    form.isMegathread,
    form.anonymousComments,
  ].join("\0");

  const controller = useComposerController<{
    thread: PostThreadResponseThreadT;
  }>({
    visible,
    sessionIdentity,
    courseId,
    draftKey,
    metadataAutosaveKey,
    initialSession: initialSeed.session,
    onReopenSession,
    computeBodyDiff: (body) =>
      mode === "edit" && existingThread !== null && body !== originalMarkdown,
    hasChanges: (body) =>
      mode === "create"
        ? form.title.trim().length > 0 || hasMeaningfulContent(body, "markdown")
        : hasMetadataDiff || body !== originalMarkdown,
    buildDraftSnapshot: (body, now) =>
      buildThreadDraftSnapshot({
        mode,
        courseId,
        draftKey,
        existingThread,
        values: form,
        privateThreadsOnly,
        body,
        now,
      }),
    validate: (body) => {
      if (!form.title.trim()) return "Please enter a title.";
      if (!hasMeaningfulContent(body, "markdown")) {
        return "Please enter a message body.";
      }
      return null;
    },
    buildConfirmDialog: () =>
      buildThreadConfirmDialog({
        mode,
        title: form.title,
        threadType: form.threadType,
        isPrivate: form.isPrivate,
        isAnonymous: form.isAnonymous,
        privateThreadsOnly,
      }),
    buildSubmission: (body) => {
      const payload = buildThreadSubmitPayload({
        mode,
        existingThread,
        values: form,
        xmlContent: markdownToEdXml(body),
        staff,
        privateThreadsOnly,
      });

      if (mode === "edit") {
        if (!existingThread) return null;
        return {
          effect: editThread(existingThread.id, payload),
          actionLabel: "thread edit",
          threadNumber: existingThread.number,
          onSucceeded: async (result) => {
            await runtime
              .runPromise(syncEditedThreadToDb(result.thread))
              .catch((err) => {
                console.warn("[ThreadComposer] local DB update failed:", err);
              });
            onSuccess(result.thread);
          },
        };
      }

      return {
        effect: postThread(courseId, payload),
        actionLabel: "new thread",
        onSucceeded: async (result) => {
          await runtime
            .runPromise(syncCreatedThreadToDb(courseId, result.thread))
            .catch((err) => {
              console.warn("[ThreadComposer] local DB sync failed:", err);
            });
          onSuccess(result.thread);
        },
      };
    },
    onClose,
  });

  const selectedCategoryObj = useMemo(
    () => categories.find((c) => c.name === form.category) ?? null,
    [categories, form.category],
  );

  const showDiscardButton =
    mode === "create"
      ? form.title.trim().length > 0 ||
        controller.hasBodyContent ||
        controller.restoredFromDraft
      : hasMetadataDiff ||
        controller.hasBodyDiff ||
        controller.restoredFromDraft;

  return (
    <ComposerModalShell
      visible={visible}
      courseId={courseId}
      title={mode === "edit" ? "Edit Thread" : "New Thread"}
      isEdit={mode === "edit"}
      showDiscardButton={showDiscardButton}
      submitButton={
        mode === "edit"
          ? { accessibilityLabel: "Send edited thread", iconOnly: true }
          : {
              accessibilityLabel: "Post thread",
              label: "Post",
              submittingLabel: "Posting...",
            }
      }
      controller={controller}
      editorMinHeight={isWide ? 340 : 220}
      beforeBanners={
        mode === "edit" && existingThread ? (
          <ThreadEditMetadataBadges
            existingThread={existingThread}
            isDark={isDark}
          />
        ) : undefined
      }
      headerFields={
        <>
          <View className="gap-y-1.5">
            <Text className="font-display-semibold text-xs tracking-wide text-gray-500 uppercase dark:text-neutral-400">
              Title
            </Text>
            <TextInput
              value={form.title}
              onChangeText={(next) => {
                updateForm({ title: next });
                controller.clearError();
              }}
              placeholder="Give your thread a clear title..."
              placeholderTextColor={isDark ? "#737373" : "#9ca3af"}
              editable={!controller.submitting}
              returnKeyType="next"
              className="font-display-semibold rounded-xl border border-gray-300 bg-white px-3.5 py-3 text-base text-gray-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-slate-100"
            />
          </View>

          {mode === "create" && (
            <ThreadTypeVisibilityFields
              threadType={form.threadType}
              isPrivate={form.isPrivate}
              isAnonymous={form.isAnonymous}
              privateThreadsOnly={privateThreadsOnly}
              allowPrivate={allowPrivate}
              allowAnonymous={allowAnonymous}
              staff={staff}
              disabled={controller.submitting}
              openDropdown={openDropdown}
              onToggleDropdown={(kind) =>
                setOpenDropdown((prev) => (prev === kind ? null : kind))
              }
              onSelectType={(threadType) => {
                updateForm({ threadType });
                setOpenDropdown(null);
              }}
              onSelectVisibility={(next) => {
                updateForm(next);
                setOpenDropdown(null);
              }}
            />
          )}

          <ThreadCategoryCascade
            categories={categories}
            category={form.category}
            subcategory={form.subcategory}
            subsubcategory={form.subsubcategory}
            showTemplateButton={
              mode === "create" &&
              Boolean(selectedCategoryObj?.threadTemplate) &&
              !controller.hasBodyContent
            }
            selectedCategoryName={selectedCategoryObj?.name ?? null}
            onSelectCategory={(name) =>
              updateForm({
                category: name,
                subcategory: "",
                subsubcategory: "",
              })
            }
            onSelectSubcategory={(name) =>
              updateForm({ subcategory: name, subsubcategory: "" })
            }
            onSelectSubsubcategory={(name) =>
              updateForm({ subsubcategory: name })
            }
            onInsertTemplate={() => {
              const templateXml = selectedCategoryObj?.threadTemplate;
              if (!templateXml) return;
              controller.editorRef.current?.replaceContent(
                edXmlToMarkdown(templateXml),
              );
            }}
          />

          <Text className="font-display-semibold text-xs tracking-wide text-gray-500 uppercase dark:text-neutral-400">
            Content
          </Text>
        </>
      }
      footerFields={
        staff ? (
          <ThreadStaffOptions
            isPinned={form.isPinned}
            isMegathread={form.isMegathread}
            anonymousComments={form.anonymousComments}
            disabled={controller.submitting}
            onChangePinned={(isPinned) => updateForm({ isPinned })}
            onChangeMegathread={(isMegathread) => updateForm({ isMegathread })}
            onChangeAnonymousComments={(anonymousComments) =>
              updateForm({ anonymousComments })
            }
          />
        ) : undefined
      }
    />
  );
}
