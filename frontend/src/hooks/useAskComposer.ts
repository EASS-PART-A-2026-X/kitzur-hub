/**
 * The Ask composer's state: the question being written and the lecture it is for.
 */
import { useState } from "react";
import type { Lecture } from "../api/types";
import { useAskDraft } from "./useAskDraft";

interface AskComposerOptions {
  courseId: number;
  lectures: Lecture[];
  /** Locks the scope to this lecture and gives it a draft of its own. */
  fixedLectureId?: number;
  /** Lecture to preselect (from the URL), when it belongs to the course. */
  initialLectureId: string | null;
}

/**
 * Follow the question together with its scope, so it is sent where it was written for.
 *
 * @param options The course, its lectures and an optional fixed or initial lecture scope.
 * @returns The question, its scope (null for all lectures) and a setter for each.
 */
export function useAskComposer({
  courseId,
  lectures,
  fixedLectureId,
  initialLectureId,
}: AskComposerOptions) {
  const { draft, setDraft } = useAskDraft(courseId, fixedLectureId);
  const { question } = draft;
  // Undefined until the user picks a scope or writes; null is all lectures. A restored draft's scope
  // counts as picked, so it stays after the draft is sent.
  const [picked, setPicked] = useState(draft.lectureId);
  // Undefined while the URL names a lecture that is not in the list (yet).
  const fromUrl =
    initialLectureId === null ? null : lectures.find((l) => String(l.id) === initialLectureId)?.id;
  // A written question keeps the scope it was written for, also over the one in the URL.
  const chosen = question === "" ? picked : draft.lectureId;
  // A lecture deleted in another tab is no scope. An empty list may still be loading.
  const gone = chosen != null && lectures.length > 0 && !lectures.some((l) => l.id === chosen);
  const settled = chosen === undefined || gone ? fromUrl : chosen;

  /**
   * Save the question with its scope; the scope stays picked after the question is sent.
   *
   * @param next The question's text.
   * @param lectureId The lecture to ask about, null for all, undefined when not settled yet.
   */
  const write = (next: string, lectureId: number | null | undefined) => {
    setPicked(lectureId);
    setDraft({ question: next, lectureId });
  };

  return {
    question,
    scope: fixedLectureId ?? settled ?? null,
    setQuestion: (next: string) => write(next, settled),
    setScope: (lectureId: number | null) => write(question, lectureId),
  };
}
