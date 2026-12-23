/**
 * Pure mock exam helpers: how far a question is answered (respecting choose-k), the answers
 * sent on submit, the question a grading error belongs to, and the exam clock.
 */
import { ANSWER_TYPE, FINAL_FORMAT, GRADING_ERROR_CODE } from "../api/generated";
import type {
  GradingProblem,
  MockExamQuestion,
  MockExamSubmitBody,
  PracticePart,
} from "../api/types";
import { EXAM_TIME_WARNING_MINUTES } from "../config/exams";
import type { ExamDrafts, ExamPartDraft } from "./examDraft";
import { collectAnswers, EMPTY_DRAFT, leafParts, toAnswer } from "./practice";

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

/** How much of one question is answered. */
export interface QuestionProgress {
  /** Top-level parts answered online or marked as solved on paper. */
  answered: number;
  /** Top-level parts that need an answer: k under choose-k, else every part. */
  required: number;
  /** Total top-level parts in the question. */
  answerable: number;
}

/**
 * Whether one leaf part has an answer entered or was marked as solved on paper.
 *
 * @param leaf A leaf part.
 * @param draft The student's draft for that leaf.
 * @returns True when the leaf counts as done.
 */
function isLeafDone(leaf: PracticePart, draft: ExamPartDraft): boolean {
  if (leaf.answer_type === ANSWER_TYPE.RUBRIC) return draft.paperDone === true;
  return toAnswer(leaf, draft) !== null;
}

/**
 * Count the completed top-level parts of a question against what it requires.
 *
 * @param question The question.
 * @param drafts The question's drafts by part id.
 * @returns Answered, required and total part counts.
 */
export function questionProgress(
  question: MockExamQuestion,
  drafts: Record<string, ExamPartDraft> = {},
): QuestionProgress {
  const answered = question.parts.filter((part) =>
    leafParts([part]).every((leaf) => isLeafDone(leaf, drafts[leaf.id] ?? EMPTY_DRAFT)),
  ).length;
  const required = question.choose_k ?? question.parts.length;
  return { answered, required, answerable: question.parts.length };
}

/**
 * Whether a question has every answer it requires.
 *
 * @param progress The question's progress.
 * @returns True when complete.
 */
export function isComplete(progress: QuestionProgress): boolean {
  return progress.answered >= progress.required;
}

/**
 * Collect every question's choice and final answers, keyed by question id.
 *
 * @param questions The exam's questions.
 * @param drafts The drafts by question id.
 * @returns The submit body.
 */
export function collectExamAnswers(
  questions: MockExamQuestion[],
  drafts: ExamDrafts,
): MockExamSubmitBody {
  const answers: NonNullable<MockExamSubmitBody["answers"]> = {};
  for (const question of questions) {
    const list = collectAnswers(question.parts, drafts[question.id] ?? {});
    if (list.length > 0) answers[question.id] = list;
  }
  return { answers };
}

/**
 * Whether a leaf part's answer type and format can produce a given grading error code.
 *
 * @param leaf A leaf part.
 * @param code The server's grading error code.
 * @returns True when the error code is compatible with the leaf part.
 */
function problemMatchesLeaf(leaf: PracticePart, code: GradingProblem["code"]): boolean {
  switch (code) {
    case GRADING_ERROR_CODE.NUMBER_INVALID:
      return leaf.answer_type === ANSWER_TYPE.FINAL && leaf.final_format === FINAL_FORMAT.NUMBER;
    case GRADING_ERROR_CODE.EDGE_INVALID:
      return leaf.answer_type === ANSWER_TYPE.FINAL && leaf.final_format === FINAL_FORMAT.EDGE_LIST;
    case GRADING_ERROR_CODE.SEQUENCE_EMPTY:
    case GRADING_ERROR_CODE.SEQUENCE_UNCLEAR:
      return leaf.answer_type === ANSWER_TYPE.FINAL && leaf.final_format === FINAL_FORMAT.SEQUENCE;
    case GRADING_ERROR_CODE.CHOICE_OUT_OF_RANGE:
      return leaf.answer_type === ANSWER_TYPE.CHOICE;
    case GRADING_ERROR_CODE.UNKNOWN_RUBRIC_ITEMS:
    case GRADING_ERROR_CODE.DUPLICATE_TICKS:
      return leaf.answer_type === ANSWER_TYPE.RUBRIC;
    default:
      return true;
  }
}

/**
 * Find the question a grading error belongs to.
 *
 * Developer note: the error names only a part id, and part ids may repeat across questions,
 * so a question whose matching leaf is compatible with the error code and actually sent a
 * non-empty answer is preferred over cleared drafts or incompatible part types.
 *
 * @param questions The exam's questions.
 * @param problem The grading error.
 * @param drafts The drafts by question id.
 * @returns The question's id, or null when no question has the part.
 */
export function questionOfProblem(
  questions: MockExamQuestion[],
  problem: GradingProblem,
  drafts: ExamDrafts,
): number | null {
  const candidates = questions.flatMap((question) => {
    const leaf = leafParts(question.parts).find((part) => part.id === problem.part_id);
    return leaf ? [{ question, leaf }] : [];
  });
  const compatible = candidates.filter(({ leaf }) => problemMatchesLeaf(leaf, problem.code));
  const hasAnswer = ({ question, leaf }: { question: MockExamQuestion; leaf: PracticePart }) =>
    toAnswer(leaf, drafts[question.id]?.[leaf.id] ?? EMPTY_DRAFT) !== null;
  const pick =
    compatible.find(hasAnswer) ?? compatible[0] ?? candidates.find(hasAnswer) ?? candidates[0];
  return pick?.question.id ?? null;
}

/**
 * Seconds left on the exam clock, negative once time is up.
 *
 * @param startedAt When the server started the attempt (ISO instant).
 * @param durationMinutes The exam's length.
 * @param now The current time in milliseconds.
 * @returns Whole seconds left.
 */
export function secondsLeft(startedAt: string, durationMinutes: number, now: number): number {
  const end = Date.parse(startedAt) + durationMinutes * SECONDS_PER_MINUTE * MS_PER_SECOND;
  return Math.ceil((end - now) / MS_PER_SECOND);
}

/**
 * Whether the clock is in its last minutes, when the timer turns to its warning colour.
 *
 * @param seconds Seconds left.
 * @returns True under the warning threshold.
 */
export function timeIsShort(seconds: number): boolean {
  return seconds < EXAM_TIME_WARNING_MINUTES * SECONDS_PER_MINUTE;
}

/**
 * Whole seconds between two instants.
 *
 * @param from Earlier ISO instant.
 * @param to Later ISO instant.
 * @returns The seconds, never negative.
 */
export function secondsBetween(from: string, to: string): number {
  return Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / MS_PER_SECOND));
}
