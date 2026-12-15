/**
 * A mock exam attempt's unsent answers in localStorage, so a reload or a closed tab does not
 * lose them. Stored per attempt, by question id and then by part id.
 */
import { STORAGE_KEYS } from "../config/constants";
import { isRecord } from "./guards";
import type { PartDraft } from "./practice";
import { readJson, removeKey, writeJson } from "./storage";

/** One part's draft per part id, per question id. */
export type ExamDrafts = Record<string, Record<string, PartDraft>>;

/**
 * The storage key of one attempt's draft.
 *
 * @param attemptId Attempt id.
 * @returns The key, such as `kh.examDraft.12`.
 */
export function examDraftKey(attemptId: number): string {
  return `${STORAGE_KEYS.examDraft}.${attemptId}`;
}

/**
 * Whether a stored value is a part draft.
 *
 * @param value A parsed value.
 * @returns True when it has the fields of a `PartDraft`.
 */
function isPartDraft(value: unknown): value is PartDraft {
  return (
    isRecord(value) &&
    (value.chosen === null || typeof value.chosen === "number") &&
    typeof value.value === "string" &&
    Array.isArray(value.ticked) &&
    value.ticked.every((id) => typeof id === "string")
  );
}

/**
 * Read an attempt's saved draft, keeping only well-formed part drafts.
 *
 * @param attemptId Attempt id.
 * @returns The drafts, empty when none are stored or the stored value is corrupt.
 */
export function readExamDraft(attemptId: number): ExamDrafts {
  const stored = readJson(examDraftKey(attemptId), null);
  if (!isRecord(stored)) return {};
  const drafts: ExamDrafts = {};
  for (const [questionId, parts] of Object.entries(stored)) {
    if (!isRecord(parts)) continue;
    drafts[questionId] = Object.fromEntries(
      Object.entries(parts).filter((entry): entry is [string, PartDraft] => isPartDraft(entry[1])),
    );
  }
  return drafts;
}

/**
 * Save an attempt's draft.
 *
 * @param attemptId Attempt id.
 * @param drafts The drafts to keep.
 */
export function writeExamDraft(attemptId: number, drafts: ExamDrafts): void {
  writeJson(examDraftKey(attemptId), drafts);
}

/**
 * Forget an attempt's draft once the server holds its answers.
 *
 * @param attemptId Attempt id.
 */
export function clearExamDraft(attemptId: number): void {
  removeKey(examDraftKey(attemptId));
}
