/**
 * State and actions for an active practice session: current question, per-question drafts,
 * server grading, rubric saving, advancing and keyboard shortcut wiring.
 */
import { type RefObject, useEffect, useState } from "react";
import { gradingProblemOf } from "../../api/errors";
import type { AttemptResult, GradingProblem, PracticeQuestion } from "../../api/types";
import {
  CHOICE_PART_ATTR,
  OPTION_INDEX_ATTR,
  PRACTICE_OPTION_SELECTOR,
} from "../../config/practice";
import { useNotify } from "../../hooks/useNotify";
import { useAnswerQuestion, useSaveRubric } from "../../hooks/usePractice";
import { usePracticeKeys } from "../../hooks/usePracticeKeys";
import { useTopOnChange } from "../../hooks/useTopOnChange";
import {
  collectAnswers,
  collectTicks,
  EMPTY_DRAFT,
  type PartDraft,
  rubricParts,
} from "../../lib/practice";
import { clearRound, hasProgress, type RoundProgress, writeRound } from "../../lib/practiceRound";
import { activeChoicePart, needsAnswers } from "./practiceSessionHelpers";

/** Active session state and handlers returned by `usePracticeRunner`. */
interface PracticeRunner {
  /** The element around the open question, focused when no control inside it should be. */
  frameRef: RefObject<HTMLDivElement | null>;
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
  optionCount: number;
  updateDraft: (partId: string, change: Partial<PartDraft>) => void;
  pickChoice: (index: number) => void;
  submitCurrent: () => void;
  saveRubricTicks: () => void;
  next: () => void;
  /** End the round before its last question. */
  finish: () => void;
}

/** What `useTopOnChange` watches once the end screen replaced the questions. */
const ROUND_END = "end";

/**
 * Move focus after a number key picked an option, so pressing Enter next submits: to the new
 * option when an old one was focused, else to the question, away from a control that keeps Enter
 * (such as the lecture page's focused tab).
 *
 * @param partId The choice part whose option changed.
 * @param index Newly picked 0-based option index.
 * @param activeElement The element focused before the key press.
 * @param frame The element around the question.
 */
function syncOptionFocus(
  partId: string,
  index: number,
  activeElement: Element | null,
  frame: HTMLElement | null,
): void {
  const group = activeElement?.closest(`[${CHOICE_PART_ATTR}]`);
  if (!group || group.getAttribute(CHOICE_PART_ATTR) !== partId) {
    frame?.focus({ preventScroll: true });
    return;
  }
  const target = group.querySelector(
    `${PRACTICE_OPTION_SELECTOR}[${OPTION_INDEX_ATTR}="${index}"]`,
  );
  if (target instanceof HTMLElement) target.focus();
}

/**
 * Manage one practice round's progression, drafts, mutations and keyboard shortcuts, and keep the
 * round stored until it ends.
 *
 * @param courseId Course id for cache invalidation on attempt mutations.
 * @param questions Questions of the current round.
 * @param roundId Where the round is stored.
 * @param start Where the round starts: its beginning, or how far a continued one got.
 * @returns Current question state and action handlers.
 */
export function usePracticeRunner(
  courseId: number,
  questions: PracticeQuestion[],
  roundId: string,
  start: RoundProgress,
): PracticeRunner {
  const notify = useNotify();
  const answer = useAnswerQuestion(courseId);
  const saveTicks = useSaveRubric(courseId);
  const [position, setPosition] = useState(start.position);
  const [stopped, setStopped] = useState(false);
  const [results, setResults] = useState<Record<number, AttemptResult>>(start.results);
  const [drafts, setDrafts] = useState<Record<string, PartDraft>>(start.drafts);

  const active = !stopped && position < questions.length;
  const question = active ? questions[position] : null;
  const frameRef = useTopOnChange<HTMLDivElement>(active ? position : ROUND_END);
  const result = question ? (results[question.id] ?? null) : null;
  const answers = question ? collectAnswers(question.parts, drafts) : [];
  const rubrics = question ? rubricParts(question.parts) : [];
  const primaryChoice = question ? activeChoicePart(question, null, drafts) : null;
  const canCheck = Boolean(
    question && !result && !answer.isPending && (answers.length > 0 || rubrics.length > 0),
  );
  const needsRubricSave = Boolean(
    result &&
      rubrics.some(
        (part) => !result.part_results.find((item) => item.part_id === part.id)?.answered,
      ),
  );

  // A round nobody answered yet is not stored, so it does not push out an older open one.
  useEffect(() => {
    const progress = { position, results, drafts };
    if (!active) clearRound(roundId);
    else if (hasProgress(progress)) writeRound(roundId, questions, progress);
  }, [active, roundId, questions, position, results, drafts]);

  /** Keep a graded attempt for its question. @param graded Graded attempt from the server. */
  const keep = (graded: AttemptResult) =>
    setResults((all) => ({ ...all, [graded.question_id]: graded }));

  /** Merge a change into one part's draft and clear any stale grading error. */
  const updateDraft = (partId: string, change: Partial<PartDraft>) => {
    answer.reset();
    setDrafts((all) => ({ ...all, [partId]: { ...(all[partId] ?? EMPTY_DRAFT), ...change } }));
  };

  /** Pick an option on a single-choice flashcard by click. */
  const pickChoice = (index: number) => {
    if (!primaryChoice) return;
    updateDraft(primaryChoice.id, { chosen: index });
  };

  /** Pick an option via a number key on the focused or first unanswered choice part. */
  const pickByKey = (index: number, activeElement: Element | null): boolean => {
    if (!question) return false;
    const part = activeChoicePart(question, activeElement, drafts);
    if (!part?.options || index >= part.options.length) return false;
    updateDraft(part.id, { chosen: index });
    syncOptionFocus(part.id, index, activeElement, frameRef.current);
    return true;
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

  /**
   * Save rubric self-grading ticks for the current question.
   *
   * @param onSaved Runs once the server has regraded the attempt.
   */
  const saveTicksThen = (onSaved?: () => void) => {
    if (!question || !result || saveTicks.isPending) return;
    saveTicks.mutate(
      { attemptId: result.id, update: { rubric: collectTicks(question.parts, drafts) } },
      {
        onSuccess: (graded) => {
          keep(graded);
          onSaved?.();
        },
        onError: notify.error,
      },
    );
  };
  /** Save the ticks and stay on the question. */
  const saveRubricTicks = () => saveTicksThen();

  /** Move to the next question (or the end screen) and clear drafts. */
  const advance = () => {
    answer.reset();
    setDrafts({});
    setPosition((current) => current + 1);
  };

  /** Leave the question, first saving ticks the student made but did not save. @param leave How. */
  const leaveWith = (leave: () => void) => {
    const ticked = rubrics.some((part) => drafts[part.id]?.ticked.length);
    if (needsRubricSave && ticked) saveTicksThen(leave);
    else leave();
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
    canPick: Boolean(question && !result && !answer.isPending),
    onPick: pickByKey,
    onEnter: enterAction,
    needsAnswers: Boolean(question && !result && needsAnswers(question, drafts)),
  });

  return {
    frameRef,
    position,
    question,
    result,
    results,
    drafts,
    chosen: primaryChoice ? (drafts[primaryChoice.id]?.chosen ?? null) : null,
    sending: answer.isPending,
    savingTicks: saveTicks.isPending,
    problem: gradingProblemOf(answer.error),
    canCheck,
    needsRubricSave,
    optionCount: primaryChoice?.options?.length ?? 0,
    updateDraft,
    pickChoice,
    submitCurrent,
    saveRubricTicks,
    next: () => leaveWith(advance),
    finish: () => leaveWith(() => setStopped(true)),
  };
}
