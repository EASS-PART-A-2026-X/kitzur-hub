/**
 * Which question of a running exam is on screen, kept across a reload.
 */
import { useState } from "react";
import type { MockExamAttemptDetail } from "../api/types";
import { readExamPlace, writeExamPlace } from "../lib/examPlace";

/**
 * Hold the index of the open question, starting from where the student left.
 *
 * @param attempt The in-progress attempt.
 * @returns The index and its setter.
 */
export function useExamPlace(attempt: MockExamAttemptDetail): [number, (index: number) => void] {
  const { id, started_at: startedAt, exam } = attempt;
  const [active, setActive] = useState(() => {
    const stored = readExamPlace(id, startedAt);
    const index = exam.questions.findIndex((question) => question.id === stored);
    return Math.max(0, index);
  });

  /**
   * Open a question and remember it.
   *
   * @param index The question's index.
   */
  const open = (index: number) => {
    setActive(index);
    const question = exam.questions[index];
    if (question) writeExamPlace(id, startedAt, question.id);
  };
  return [active, open];
}
