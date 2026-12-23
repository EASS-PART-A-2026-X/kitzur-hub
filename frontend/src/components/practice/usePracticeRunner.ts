/**
 * State and actions for an active practice session: current question, per-question drafts,
 * server grading, rubric saving, advancing and keyboard shortcut wiring.
 */
import { useState } from "react";
import { gradingProblemOf } from "../../api/errors";
import type { AttemptResult, GradingProblem, PracticeQuestion } from "../../api/types";
import { useNotify } from "../../hooks/useNotify";
import { useAnswerQuestion, useSaveRubric } from "../../hooks/usePractice";
import { usePracticeKeys } from "../../hooks/usePracticeKeys";
import {
  collectAnswers,
  collectTicks,
  EMPTY_DRAFT,
  type PartDraft,
  rubricParts,
} from "../../lib/practice";
import { singleChoicePart } from "./practiceSessionHelpers";

/** Active session state and handlers returned by `usePracticeRunner`. */
interface PracticeRunner {
  position: number;
  question: PracticeQuestion | null;
  result: AttemptResult | null;
  results: Record<number, AttemptResult>;
  drafts: Record<string, PartDraft>;
  chosen: number | null;
  sending: boolean;
  savingTicks: boolean;
  problem: GradingProblem | null;
  canCheck: boolean;
  needsRubricSave: boolean;
  hasChoiceShortcuts: boolean;
  updateDraft: (partId: string, change: Partial<PartDraft>) => void;
  pickChoice: (index: number) => void;
  submitCurrent: () => void;
  saveRubricTicks: () => void;
  advance: () => void;
  clearError: () => void;
}

/**
 * Manage one practice round's progression, drafts, mutations and keyboard shortcuts.
 *
 * @param courseId Course id for cache invalidation on attempt mutations.
 * @param questions Questions of the current round.
 * @returns Current question state and action handlers.
 */
export function usePracticeRunner(courseId: number, questions: PracticeQuestion[]): PracticeRunner {
  const notify = useNotify();
  const answer = useAnswerQuestion(courseId);
  const saveTicks = useSaveRubric(courseId);
  const [position, setPosition] = useState(0);
  const [results, setResults] = useState<Record<number, AttemptResult>>({});
  const [drafts, setDrafts] = useState<Record<string, PartDraft>>({});

  const active = questions.length > 0 && position < questions.length;
  const question = active ? questions[position] : null;
  const result = question ? (results[question.id] ?? null) : null;
  const answers = question ? collectAnswers(question.parts, drafts) : [];
  const rubrics = question ? rubricParts(question.parts) : [];
  const choicePart = question ? singleChoicePart(question) : null;
  const canCheck = Boolean(
    question && !result && !answer.isPending && (answers.length > 0 || rubrics.length > 0),
  );
  const needsRubricSave = Boolean(
    result &&
      rubrics.some(
        (part) => !result.part_results.find((item) => item.part_id === part.id)?.answered,
      ),
  );

  /** Keep a graded attempt for its question. @param graded Graded attempt from the server. */
  const keep = (graded: AttemptResult) =>
    setResults((all) => ({ ...all, [graded.question_id]: graded }));

  /** Merge a change into one part's draft and clear any stale grading error. */
  const updateDraft = (partId: string, change: Partial<PartDraft>) => {
    answer.reset();
    setDrafts((all) => ({ ...all, [partId]: { ...(all[partId] ?? EMPTY_DRAFT), ...change } }));
  };

  /** Pick an option on a single-choice question (from click or keys 1-4). */
  const pickChoice = (index: number) => {
    if (!choicePart) return;
    updateDraft(choicePart.id, { chosen: index });
  };

  /** Submit the current question's answers to the server for grading. */
  const submitCurrent = () => {
    if (!question || !canCheck) return;
    answer.mutate(
      { questionId: question.id, answer: { answers } },
      {
        onSuccess: keep,
        onError: (error) => {
          // A grading problem is shown on its part; anything else gets the usual toast.
          if (!gradingProblemOf(error)) notify.error(error);
        },
      },
    );
  };

  /** Save rubric self-grading ticks for the current question. */
  const saveRubricTicks = () => {
    if (!question || !result || saveTicks.isPending) return;
    saveTicks.mutate(
      { attemptId: result.id, update: { rubric: collectTicks(question.parts, drafts) } },
      { onSuccess: keep, onError: notify.error },
    );
  };

  /** Move to the next question (or the end screen) and clear drafts. */
  const advance = () => {
    answer.reset();
    setDrafts({});
    setPosition((current) => current + 1);
  };

  const enterAction = !active
    ? null
    : !result
      ? canCheck
        ? submitCurrent
        : null
      : needsRubricSave
        ? saveTicks.isPending
          ? null
          : saveRubricTicks
        : advance;

  usePracticeKeys({
    active,
    optionCount: choicePart?.options?.length ?? 0,
    canPick: Boolean(choicePart && !result && !answer.isPending),
    onPick: pickChoice,
    onEnter: enterAction,
  });

  return {
    position,
    question,
    result,
    results,
    drafts,
    chosen: choicePart ? (drafts[choicePart.id]?.chosen ?? null) : null,
    sending: answer.isPending,
    savingTicks: saveTicks.isPending,
    problem: gradingProblemOf(answer.error),
    canCheck,
    needsRubricSave,
    hasChoiceShortcuts: choicePart !== null,
    updateDraft,
    pickChoice,
    submitCurrent,
    saveRubricTicks,
    advance,
    clearError: answer.reset,
  };
}
