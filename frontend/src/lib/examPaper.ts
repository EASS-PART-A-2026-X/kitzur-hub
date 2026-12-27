/**
 * Which open parts a student marked as solved on paper, kept in localStorage after the exam is
 * submitted. The server grades only choice and final answers, so the marks live nowhere else.
 */
import type { MockExamAttemptDetail, MockExamRubricBody } from "../api/types";
import { STORAGE_KEYS } from "../config/storage";
import { readExamDraft } from "./examDraft";
import { questionNeedsGrading } from "./examOpenPoints";
import { partKey } from "./examProblems";
import { ungradedRubricAnswers } from "./examResults";
import { isRecord } from "./guards";
import { readJson, removeKey, writeJson } from "./storage";

/**
 * The storage key of one attempt's paper marks.
 *
 * @param attemptId Attempt id.
 * @returns The key, such as `kh.examPaper.12`.
 */
export function examPaperKey(attemptId: number): string {
  return `${STORAGE_KEYS.examPaper}.${attemptId}`;
}

/**
 * Keep the paper marks of an attempt's draft, before the draft is dropped. An empty list is kept
 * too: it means that nothing was marked, unlike no record at all.
 *
 * @param attemptId Attempt id.
 * @param startedAt When the attempt began.
 */
export function keepPaperMarks(attemptId: number, startedAt: string): void {
  const parts = Object.entries(readExamDraft(attemptId, startedAt)).flatMap(
    ([questionId, drafts]) =>
      Object.entries(drafts)
        .filter(([, draft]) => draft.paperDone)
        .map(([partId]) => partKey(Number(questionId), partId)),
  );
  writeJson(examPaperKey(attemptId), { startedAt, parts });
}

/**
 * Forget an attempt's paper marks once no part waits for them.
 *
 * @param attemptId Attempt id.
 */
export function clearPaperMarks(attemptId: number): void {
  removeKey(examPaperKey(attemptId));
}

/**
 * The open parts that still wait for grading and were not marked as solved on paper.
 *
 * @param attempt The submitted attempt.
 * @returns One rubric body per question, with no ticks; empty when this browser has no marks,
 *   such as after a submit on another device.
 */
export function unsolvedRubrics(attempt: MockExamAttemptDetail): MockExamRubricBody[] {
  const stored = readJson(examPaperKey(attempt.id), null);
  if (!isRecord(stored) || stored.startedAt !== attempt.started_at) return [];
  if (!Array.isArray(stored.parts)) return [];
  const solved = new Set(stored.parts);
  return attempt.exam.questions.flatMap((question) => {
    const graded = attempt.question_results.find((item) => item.question_id === question.id);
    if (!questionNeedsGrading(question, graded)) return [];
    const rubric = ungradedRubricAnswers(graded, {}).filter(
      (answer) => !solved.has(partKey(question.id, answer.part_id)),
    );
    return rubric.length > 0 ? [{ question_id: question.id, rubric }] : [];
  });
}
