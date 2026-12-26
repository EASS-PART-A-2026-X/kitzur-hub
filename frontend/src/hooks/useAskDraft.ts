/**
 * Per-course Ask draft kept in sessionStorage for the browser session.
 */
import { useCallback, useSyncExternalStore } from "react";
import { STORAGE_KEYS } from "../config/storage";

/** Drafts that sessionStorage refused to keep (blocked or full), by course id. */
const unsaved = new Map<number, string>();

/** Mounted composers, told about every draft change. */
const listeners = new Set<() => void>();

/**
 * Follow draft changes.
 *
 * @param listener Called after any draft changes.
 * @returns The unsubscribe function.
 */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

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
 * Read a course's draft, returning an empty string when there is none or storage is blocked.
 *
 * @param courseId Course id.
 * @returns The draft, or an empty string.
 */
function readDraft(courseId: number): string {
  const kept = unsaved.get(courseId);
  if (kept !== undefined) return kept;
  try {
    return window.sessionStorage.getItem(draftKey(courseId)) ?? "";
  } catch {
    return "";
  }
}

/**
 * Save a course's draft, or remove it when empty, and tell the mounted composers.
 *
 * @param courseId Course id.
 * @param value Draft text.
 */
function writeDraft(courseId: number, value: string): void {
  unsaved.delete(courseId);
  try {
    const key = draftKey(courseId);
    if (value === "") window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    // Storage is optional: the draft then lives as long as the page.
    unsaved.set(courseId, value);
  }
  for (const listener of listeners) listener();
}

/**
 * Forget a course's unsent question.
 *
 * @param courseId Course id.
 */
export function clearAskDraft(courseId: number): void {
  writeDraft(courseId, "");
}

/**
 * Clear a course's draft after its question was sent, unless the user typed something else since.
 *
 * @param courseId Course id.
 * @param sent The question as sent (trimmed).
 */
export function clearSentAskDraft(courseId: number, sent: string): void {
  if (readDraft(courseId).trim() === sent) clearAskDraft(courseId);
}

/**
 * Keep an unsent Ask question per course for the browser session.
 *
 * @param courseId Course id.
 * @returns Current draft text and its setter.
 */
export function useAskDraft(courseId: number): {
  draft: string;
  setDraft: (value: string) => void;
} {
  const draft = useSyncExternalStore(subscribe, () => readDraft(courseId));
  const setDraft = useCallback((value: string) => writeDraft(courseId, value), [courseId]);
  return { draft, setDraft };
}
