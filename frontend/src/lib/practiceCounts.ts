/**
 * How many practice questions stand behind each choice of the practice setup.
 */
import { AnswerTypeValues } from "../api/generated";
import type { AnswerType, PracticeLectureCount } from "../api/types";

/** The questions of one lecture, or of the whole course. */
export interface QuestionCounts {
  questions: number;
  byType: Record<AnswerType, number>;
}

/**
 * Add up the counts of a lecture or of the course.
 *
 * @param rows The course's counts per lecture; lectures without questions are not in them.
 * @param lectureId The lecture, or null for every question of the course.
 * @returns The totals, all zero when there are no questions.
 */
export function questionCounts(
  rows: PracticeLectureCount[],
  lectureId: number | null,
): QuestionCounts {
  const byType: Record<AnswerType, number> = { choice: 0, final: 0, rubric: 0 };
  let questions = 0;
  for (const row of rows) {
    if (lectureId !== null && row.lecture_id !== lectureId) continue;
    questions += row.questions;
    for (const type of AnswerTypeValues) byType[type] += row.answer_types[type] ?? 0;
  }
  return { questions, byType };
}

/**
 * Counts of course-wide questions that do not belong to a specific lecture (`lecture_id === null`).
 *
 * @param rows The course's counts per lecture.
 * @returns The totals for unattached course questions.
 */
export function courseOnlyCounts(rows: PracticeLectureCount[]): QuestionCounts {
  const byType: Record<AnswerType, number> = { choice: 0, final: 0, rubric: 0 };
  let questions = 0;
  for (const row of rows) {
    if (row.lecture_id !== null) continue;
    questions += row.questions;
    for (const type of AnswerTypeValues) byType[type] += row.answer_types[type] ?? 0;
  }
  return { questions, byType };
}
