/**
 * Which answers of a running exam the server cannot read, asked while the student still works.
 */
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { api, request } from "../api/client";
import type { GradingProblem, MockExamQuestion, MockExamSubmitBody } from "../api/types";
import { HTTP_METHOD } from "../config/constants";
import type { ExamDrafts } from "../lib/examDraft";
import { mergeProblems, withoutProblem } from "../lib/examProblems";
import { collectExamAnswers } from "../lib/mockExam";

/**
 * Hold the unreadable answers of an attempt and ask the server about them.
 *
 * Developer note: a failed check stays silent. It is a courtesy during the exam, and the submit
 * applies the same rule anyway.
 *
 * @param attemptId Attempt id.
 * @param latest The newest answers.
 * @returns The problems, whether a check runs, `check()` for some questions, `reject()` after a
 *   refused submit, and `forget()` for a part being edited.
 */
export function useExamAnswerCheck(attemptId: number, latest: () => ExamDrafts) {
  const [problems, setProblems] = useState<GradingProblem[]>([]);
  const { mutateAsync, isPending } = useMutation({
    mutationFn: (body: MockExamSubmitBody): Promise<GradingProblem[]> =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/mock-exam-attempts/{attempt_id}/check", {
          params: { path: { attempt_id: attemptId } },
          body,
        }),
      ),
  });

  /**
   * Mark or clear the answers of some questions.
   *
   * @param questions The questions whose answers to check.
   */
  const check = async (questions: MockExamQuestion[]) => {
    const sent = collectExamAnswers(questions, latest());
    if (Object.keys(sent.answers ?? {}).length === 0) return;
    const found = await mutateAsync(sent).catch(() => null);
    if (!found) return;
    const now = collectExamAnswers(questions, latest());
    setProblems((marked) => mergeProblems(marked, found, sent, now));
  };

  /**
   * Mark every unreadable answer after a refused submit.
   *
   * @param questions The exam's questions.
   * @param first The one problem the refusal named, used when the check itself fails.
   * @returns The marked problems, in exam order.
   */
  const reject = async (questions: MockExamQuestion[], first: GradingProblem) => {
    const found = await mutateAsync(collectExamAnswers(questions, latest())).catch(() => null);
    const marked = found && found.length > 0 ? found : [first];
    setProblems(marked);
    return marked;
  };

  /**
   * Drop a part's mark while the student edits it.
   *
   * @param questionId The part's question.
   * @param partId The part.
   */
  const forget = (questionId: number, partId: string) =>
    setProblems((marked) => withoutProblem(marked, questionId, partId));

  return { problems, checking: isPending, check, reject, forget };
}
