import { useEffect, useState } from "react";
import {
  type Draft,
  listCourseDrafts,
  listThreadDrafts,
  subscribeDrafts,
} from "@/src/lib/drafts";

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
