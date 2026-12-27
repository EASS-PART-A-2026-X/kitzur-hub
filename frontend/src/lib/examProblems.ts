/**
 * Pure helpers for the answers of a running exam that the server could not read. The server is
 * the only judge of what is readable, since that depends on the part's key.
 */
import type { GradingProblem, MockExamQuestion, MockExamSubmitBody } from "../api/types";

const LIST_SEPARATOR = ", ";

/**
 * Name one part across the exam, since part ids repeat between questions.
 *
 * @param questionId The question, or null when the server named none.
 * @param partId The part.
 * @returns The key.
 */
export function partKey(questionId: number | null, partId: string): string {
  return `${questionId}:${partId}`;
}

/**
 * The answers of a submit body as comparable text.
 *
 * @param body A submit or check body.
 * @returns One text per answered part.
 */
function answerTexts(body: MockExamSubmitBody): Map<string, string> {
  return new Map(
    Object.entries(body.answers ?? {}).flatMap(([questionId, answers]) =>
      answers.map((answer): [string, string] => [
        partKey(Number(questionId), answer.part_id),
        JSON.stringify(answer),
      ]),
    ),
  );
}

/**
 * Take in the server's verdict on some answers. An answer edited since it was sent keeps what is
 * marked now, because the verdict is about text that is no longer there.
 *
 * @param marked The problems on screen.
 * @param found The problems the server found.
 * @param sent The answers it checked.
 * @param now The answers now.
 * @returns The problems to show.
 */
export function mergeProblems(
  marked: GradingProblem[],
  found: GradingProblem[],
  sent: MockExamSubmitBody,
  now: MockExamSubmitBody,
): GradingProblem[] {
  const current = answerTexts(now);
  const settled = new Set(
    [...answerTexts(sent)].filter(([key, text]) => current.get(key) === text).map(([key]) => key),
  );
  /** Whether the verdict still applies to a problem's part. */
  const isSettled = (problem: GradingProblem) =>
    settled.has(partKey(problem.question_id, problem.part_id));
  return [...marked.filter((problem) => !isSettled(problem)), ...found.filter(isSettled)];
}

/**
 * Drop the mark of one part, once the student edits it.
 *
 * @param marked The problems on screen.
 * @param questionId The part's question.
 * @param partId The part.
 * @returns The other problems.
 */
export function withoutProblem(
  marked: GradingProblem[],
  questionId: number,
  partId: string,
): GradingProblem[] {
  const key = partKey(questionId, partId);
  return marked.filter((problem) => partKey(problem.question_id, problem.part_id) !== key);
}

/**
 * The exam's questions that hold an unreadable answer.
 *
 * @param questions The exam's questions, in order.
 * @param problems The problems on screen.
 * @returns Those questions, in order.
 */
export function questionsWithProblems(
  questions: MockExamQuestion[],
  problems: GradingProblem[],
): MockExamQuestion[] {
  const ids = new Set(problems.map((problem) => problem.question_id));
  return questions.filter((question) => ids.has(question.id));
}

/**
 * Write question numbers as one list.
 *
 * @param questions Some of the exam's questions.
 * @returns Text such as `1, 4`.
 */
export function questionNumbers(questions: MockExamQuestion[]): string {
  return questions.map((question) => question.position).join(LIST_SEPARATOR);
}
