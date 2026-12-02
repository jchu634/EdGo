import { useEffect, useState } from "react";
import {
  type Draft,
  getDraft,
  listAllDrafts,
  listCourseDrafts,
  listThreadDrafts,
  subscribeDrafts,
} from "@/src/lib/drafts";

export function useDraft(key: string | null): Draft | null {
  const [draft, setDraft] = useState<Draft | null>(() =>
    key ? getDraft(key) : null,
  );

  useEffect(() => {
    setDraft(key ? getDraft(key) : null);
    if (!key) return;
    return subscribeDrafts(() => {
      setDraft(getDraft(key));
    });
  }, [key]);

  return draft;
}

export function useCourseDrafts(courseId: number): Draft[] {
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    listCourseDrafts(courseId),
  );

  useEffect(() => {
    setDrafts(listCourseDrafts(courseId));
    return subscribeDrafts(() => {
      setDrafts(listCourseDrafts(courseId));
    });
  }, [courseId]);

  return drafts;
}

export function useThreadDrafts(
  courseId: number,
  threadId: number | null,
): Draft[] {
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    threadId !== null ? listThreadDrafts(courseId, threadId) : [],
  );

  useEffect(() => {
    setDrafts(threadId !== null ? listThreadDrafts(courseId, threadId) : []);
    if (threadId === null) return;
    return subscribeDrafts(() => {
      setDrafts(listThreadDrafts(courseId, threadId));
    });
  }, [courseId, threadId]);

  return drafts;
}

export function useAllDrafts(): Draft[] {
  const [drafts, setDrafts] = useState<Draft[]>(() => listAllDrafts());

  useEffect(() => {
    setDrafts(listAllDrafts());
    return subscribeDrafts(() => {
      setDrafts(listAllDrafts());
    });
  }, []);

  return drafts;
}
