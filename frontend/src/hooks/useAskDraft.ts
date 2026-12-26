/**
 * Unsent Ask questions, kept in sessionStorage for the browser session: one for the course page and
 * one for each lecture's Ask tab, each with the lecture scope it was written for.
 */
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { STORAGE_KEYS } from "../config/storage";
import { isRecord } from "../lib/guards";
import { parseJson } from "../lib/storage";

/** An unsent question and where it was going to be asked. */
interface AskDraft {
  question: string;
  /** The lecture it is for, null for all lectures, or undefined while no scope was settled. */
  lectureId?: number | null;
}

const NO_DRAFT: AskDraft = { question: "" };

/** Stored drafts that sessionStorage refused to keep (blocked or full), by storage key. */
const unsaved = new Map<string, string>();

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
 * Build the storage key of one place's unsent question.
 *
 * @param courseId Course id.
 * @param fixedLectureId The lecture whose Ask tab it is, or undefined for the course page.
 * @returns The key, such as `kh.askDraft.1` or `kh.askDraft.1.5`.
 */
function draftKey(courseId: number, fixedLectureId?: number): string {
  const courseKey = `${STORAGE_KEYS.askDraft}.${courseId}`;
  return fixedLectureId === undefined ? courseKey : `${courseKey}.${fixedLectureId}`;
}

/**
 * Read a stored draft, which is null when there is none or storage is blocked.
 *
 * @param key Storage key.
 * @returns The stored text, or null.
 */
function readStored(key: string): string | null {
  const kept = unsaved.get(key);
  if (kept !== undefined) return kept;
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Turn a stored text into a draft; anything malformed counts as no draft.
 *
 * @param stored The stored text, or null.
 * @returns The draft.
 */
function parseDraft(stored: string | null): AskDraft {
  const value = parseJson(stored, null);
  if (!isRecord(value) || typeof value.question !== "string") return NO_DRAFT;
  const { question, lectureId } = value;
  return typeof lectureId === "number" || lectureId === null
    ? { question, lectureId }
    : { question };
}

/**
 * Save a draft, or remove it when its question is empty, and tell the mounted composers.
 *
 * @param key Storage key.
 * @param draft The draft.
 */
function writeDraft(key: string, draft: AskDraft): void {
  const stored = JSON.stringify(draft);
  unsaved.delete(key);
  try {
    if (draft.question === "") window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, stored);
  } catch {
    // Storage is optional: the draft then lives as long as the page. A cleared one leaves nothing.
    if (draft.question !== "") unsaved.set(key, stored);
  }
  for (const listener of listeners) listener();
}

/**
 * List the storage keys that hold a value now.
 *
 * @returns Each key once, without sessionStorage's own when it is blocked.
 */
function storedKeys(): string[] {
  try {
    return [...new Set([...unsaved.keys(), ...Object.keys(window.sessionStorage)])];
  } catch {
    return [...unsaved.keys()];
  }
}

/**
 * Forget a course's unsent questions: the course page's and every lecture's.
 *
 * @param courseId Course id.
 */
export function clearAskDraft(courseId: number): void {
  const courseKey = draftKey(courseId);
  for (const key of storedKeys()) {
    if (key === courseKey || key.startsWith(`${courseKey}.`)) writeDraft(key, NO_DRAFT);
  }
}

/**
 * Forget what a deleted lecture's drafts held, since its id may go to the next lecture: its own
 * unsent question goes, and a question written for it on a course page keeps only its text.
 *
 * @param lectureId The deleted lecture.
 */
export function forgetLectureInDrafts(lectureId: number): void {
  for (const key of storedKeys()) {
    if (!key.startsWith(`${STORAGE_KEYS.askDraft}.`)) continue;
    const [, fixedLectureId] = key.slice(STORAGE_KEYS.askDraft.length + 1).split(".");
    const draft = parseDraft(readStored(key));
    if (fixedLectureId === String(lectureId)) writeDraft(key, NO_DRAFT);
    else if (draft.lectureId === lectureId) writeDraft(key, { question: draft.question });
  }
}

/**
 * Clear a draft after its question was sent, unless the user typed something else since.
 *
 * @param courseId Course id.
 * @param fixedLectureId The lecture whose Ask tab sent it, or undefined for the course page.
 * @param sent The question as sent (trimmed).
 */
export function clearSentAskDraft(
  courseId: number,
  fixedLectureId: number | undefined,
  sent: string,
): void {
  const key = draftKey(courseId, fixedLectureId);
  if (parseDraft(readStored(key)).question.trim() === sent) writeDraft(key, NO_DRAFT);
}

/**
 * Keep an unsent Ask question for the browser session.
 *
 * @param courseId Course id.
 * @param fixedLectureId The lecture whose Ask tab this is, or undefined for the course page.
 * @returns The current draft and its setter.
 */
export function useAskDraft(
  courseId: number,
  fixedLectureId?: number,
): {
  draft: AskDraft;
  setDraft: (draft: AskDraft) => void;
} {
  const key = draftKey(courseId, fixedLectureId);
  const stored = useSyncExternalStore(subscribe, () => readStored(key));
  const draft = useMemo(() => parseDraft(stored), [stored]);
  const setDraft = useCallback((next: AskDraft) => writeDraft(key, next), [key]);
  return { draft, setDraft };
}
