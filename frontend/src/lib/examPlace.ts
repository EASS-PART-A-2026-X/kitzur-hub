/**
 * The question a student has open in a running exam, in localStorage, so a reload returns to it.
 * It has its own key: an exam without answers has no draft, and other tabs must not follow it.
 */
import { STORAGE_KEYS } from "../config/storage";
import { isRecord } from "./guards";
import { readJson, removeKey, writeJson } from "./storage";

/**
 * The storage key of one attempt's open question.
 *
 * @param attemptId Attempt id.
 * @returns The key, such as `kh.examPlace.12`.
 */
function examPlaceKey(attemptId: number): string {
  return `${STORAGE_KEYS.examPlace}.${attemptId}`;
}

/**
 * Read the open question of an attempt.
 *
 * @param attemptId Attempt id.
 * @param startedAt When the attempt began; another start means a reused id.
 * @returns The question id, or null when none is stored for this attempt.
 */
export function readExamPlace(attemptId: number, startedAt: string): number | null {
  const stored = readJson(examPlaceKey(attemptId), null);
  if (!isRecord(stored) || stored.startedAt !== startedAt) return null;
  return typeof stored.questionId === "number" ? stored.questionId : null;
}

/**
 * Remember the open question of an attempt.
 *
 * @param attemptId Attempt id.
 * @param startedAt When the attempt began.
 * @param questionId The open question.
 */
export function writeExamPlace(attemptId: number, startedAt: string, questionId: number): void {
  writeJson(examPlaceKey(attemptId), { startedAt, questionId });
}

/**
 * Forget the open question once the attempt is submitted.
 *
 * @param attemptId Attempt id.
 */
export function clearExamPlace(attemptId: number): void {
  removeKey(examPlaceKey(attemptId));
}
