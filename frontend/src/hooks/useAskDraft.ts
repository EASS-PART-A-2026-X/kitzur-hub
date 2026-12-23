/**
 * Per-course Ask draft kept in sessionStorage for the browser session.
 */
import { useCallback, useEffect, useState } from "react";
import { STORAGE_KEYS } from "../config/storage";

/**
 * Build the sessionStorage key for one course's unsent question.
 *
 * @param courseId Course id.
 * @returns The key, such as `kh.askDraft.1`.
 */
function draftKey(courseId: number): string {
  return `${STORAGE_KEYS.askDraft}.${courseId}`;
}

/**
 * Read a course's saved draft from sessionStorage, returning an empty string on any failure.
 *
 * @param courseId Course id.
 * @returns The saved draft, or an empty string.
 */
function readDraft(courseId: number): string {
  try {
    return window.sessionStorage.getItem(draftKey(courseId)) ?? "";
  } catch {
    return "";
  }
}

/**
 * Save a course's draft in sessionStorage, or remove the key when empty.
 *
 * @param courseId Course id.
 * @param value Draft text.
 */
function writeDraft(courseId: number, value: string): void {
  try {
    const key = draftKey(courseId);
    if (value === "") window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    // Storage is optional: the composer works the same without it.
  }
}

/**
 * Keep an unsent Ask question per course for the browser session, and clear it on send.
 *
 * @param courseId Course id.
 * @returns Current draft text, setter, and clearer.
 */
export function useAskDraft(courseId: number): {
  draft: string;
  setDraft: (value: string) => void;
  clearDraft: () => void;
} {
  const [state, setState] = useState(() => ({ courseId, text: readDraft(courseId) }));

  useEffect(() => {
    setState({ courseId, text: readDraft(courseId) });
  }, [courseId]);

  const setDraft = useCallback(
    (value: string) => {
      writeDraft(courseId, value);
      setState({ courseId, text: value });
    },
    [courseId],
  );

  const clearDraft = useCallback(() => {
    writeDraft(courseId, "");
    setState({ courseId, text: "" });
  }, [courseId]);

  const draft = state.courseId === courseId ? state.text : readDraft(courseId);
  return { draft, setDraft, clearDraft };
}
