/**
 * A mock exam attempt's unsent answers in localStorage, so a reload or a closed tab does not
 * lose them. Stored per attempt, by question id and then by part id.
 *
 * Developer note: the database gives a deleted attempt's id to the next one, so the attempt's
 * start time is stored with its answers, and a draft from another start is ignored.
 */
import { STORAGE_KEYS } from "../config/storage";
import { clearExamPlace } from "./examPlace";
import { isRecord } from "./guards";
import { EMPTY_DRAFT, type PartDraft } from "./practice";
import { readJson, removeKey, writeJson } from "./storage";

/** One part's draft in a mock exam: practice fields plus a paper-done flag for rubric parts. */
export interface ExamPartDraft extends PartDraft {
  /** Whether the student marked this open/rubric part as solved on paper. */
  paperDone?: boolean;
}

/** One part's draft per part id, per question id. */
export type ExamDrafts = Record<string, Record<string, ExamPartDraft>>;

/**
 * The storage key of one attempt's draft.
 *
 * @param attemptId Attempt id.
 * @returns The key, such as `kh.examDraft.12`.
 */
export function examDraftKey(attemptId: number): string {
  return `${STORAGE_KEYS.examDraft}.${attemptId}`;
}

/** Only unsigned integer keys are valid question ids in stored drafts (blocks __proto__, etc.). */
const QUESTION_ID_PATTERN = /^\d+$/;

/**
 * Whether a stored value is a part draft.
 *
 * @param value A parsed value.
 * @returns True when it has the fields of an `ExamPartDraft`.
 */
export function isPartDraft(value: unknown): value is ExamPartDraft {
  return (
    isRecord(value) &&
    (value.chosen === null ||
      (typeof value.chosen === "number" && Number.isInteger(value.chosen) && value.chosen >= 0)) &&
    typeof value.value === "string" &&
    Array.isArray(value.ticked) &&
    value.ticked.every((id) => typeof id === "string") &&
    (value.paperDone === undefined || typeof value.paperDone === "boolean")
  );
}

/**
 * Whether a part draft holds no student input.
 *
 * @param draft A part draft.
 * @returns True when choice, final text, rubric ticks and solved-on-paper are all empty.
 */
function isEmptyPartDraft(draft: ExamPartDraft): boolean {
  return (
    draft.chosen === null && draft.value === "" && draft.ticked.length === 0 && !draft.paperDone
  );
}

/**
 * Check a stored draft, keeping only well-formed part drafts.
 *
 * @param stored A parsed value.
 * @param startedAt When the attempt began, as the server sent it.
 * @returns The drafts, empty when none are stored, they belong to an earlier attempt with this
 *   id, or the stored value is corrupt.
 */
export function parseExamDraft(stored: unknown, startedAt: string): ExamDrafts {
  if (!isRecord(stored) || stored.startedAt !== startedAt || !isRecord(stored.answers)) return {};
  const drafts: ExamDrafts = {};
  for (const [questionId, parts] of Object.entries(stored.answers)) {
    if (!QUESTION_ID_PATTERN.test(questionId) || !isRecord(parts)) continue;
    const validParts = Object.entries(parts).filter((entry): entry is [string, ExamPartDraft] =>
      isPartDraft(entry[1]),
    );
    if (validParts.length > 0) drafts[questionId] = Object.fromEntries(validParts);
  }
  return drafts;
}

/**
 * Read an attempt's saved draft.
 *
 * @param attemptId Attempt id.
 * @param startedAt When the attempt began, as the server sent it.
 * @returns The valid stored drafts, see `parseExamDraft`.
 */
export function readExamDraft(attemptId: number, startedAt: string): ExamDrafts {
  return parseExamDraft(readJson(examDraftKey(attemptId), null), startedAt);
}

/**
 * Apply the parts that differ between two versions of a stored draft to the answers on screen.
 * Every other answer on screen stays, also one that could not be stored.
 *
 * @param drafts The answers on screen.
 * @param before The older stored version; empty to take every part of `after`.
 * @param after The newer stored version.
 * @returns The merged answers.
 */
export function applyDraftChanges(
  drafts: ExamDrafts,
  before: ExamDrafts,
  after: ExamDrafts,
): ExamDrafts {
  const next = { ...drafts };
  for (const questionId of Object.keys({ ...before, ...after })) {
    const old = before[questionId] ?? {};
    const now = after[questionId] ?? {};
    const changed = Object.keys({ ...old, ...now }).filter(
      (partId) => JSON.stringify(old[partId]) !== JSON.stringify(now[partId]),
    );
    next[questionId] = {
      ...drafts[questionId],
      ...Object.fromEntries(changed.map((partId) => [partId, now[partId] ?? EMPTY_DRAFT])),
    };
  }
  return next;
}

/**
 * Save an attempt's draft, or remove the key when every part draft is empty.
 *
 * @param attemptId Attempt id.
 * @param startedAt When the attempt began, as the server sent it.
 * @param drafts The drafts to keep.
 * @returns False when the browser did not store them.
 */
export function writeExamDraft(attemptId: number, startedAt: string, drafts: ExamDrafts): boolean {
  const nonEmpty: ExamDrafts = {};
  for (const [questionId, parts] of Object.entries(drafts)) {
    if (!QUESTION_ID_PATTERN.test(questionId)) continue;
    const kept = Object.entries(parts).filter(([, draft]) => !isEmptyPartDraft(draft));
    if (kept.length > 0) nonEmpty[questionId] = Object.fromEntries(kept);
  }
  if (Object.keys(nonEmpty).length === 0) {
    removeKey(examDraftKey(attemptId));
    return true;
  }
  return writeJson(examDraftKey(attemptId), { startedAt, answers: nonEmpty });
}

/**
 * Forget an attempt's draft, and the question left open, once the server holds its answers.
 *
 * @param attemptId Attempt id.
 */
export function clearExamDraft(attemptId: number): void {
  removeKey(examDraftKey(attemptId));
  clearExamPlace(attemptId);
}
