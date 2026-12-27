/**
 * An active practice session: one question at a time with a fixed bottom action bar and keyboard
 * shortcuts, followed by an end screen that lists missed questions and retries them.
 */
import { Group, Progress, Stack, Text, UnstyledButton } from "@mantine/core";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import type { PracticeQuestion } from "../../api/types";
import { PERCENT } from "../../config/constants";
import { PRACTICE_FEEDBACK_SELECTOR, PRACTICE_OPTION_SELECTOR } from "../../config/practice";
import { scrollToElement } from "../../lib/motion";
import { isFlashcardQuestion, leafParts } from "../../lib/practice";
import { clearRound, ROUND_START, type RoundProgress } from "../../lib/practiceRound";
import { FlashcardQuestion } from "./FlashcardQuestion";
import { PracticeActionBar } from "./PracticeActionBar";
import { PracticeEndScreen } from "./PracticeEndScreen";
import { QuestionCard } from "./QuestionCard";
import { usePracticeRunner } from "./usePracticeRunner";

interface PracticeSessionProps {
  courseId: number;
  questions: PracticeQuestion[];
  /** Where the unfinished round is stored. */
  roundId: string;
  /** How far a continued round already got. */
  progress?: RoundProgress;
  onRetryMissed: (questionIds: number[]) => void;
  onRestart: () => void;
  /** Leave the round for the setup screen; omit where there is none. */
  onExit?: () => void;
}

/**
 * Walk through the session's questions one by one, then show the end screen.
 *
 * @param props Questions and navigation handlers.
 * @returns The current question with its bottom bar, or the end screen.
 */
export function PracticeSession({
  courseId,
  questions,
  roundId,
  progress = ROUND_START,
  onRetryMissed,
  onRestart,
  onExit,
}: PracticeSessionProps) {
  const { t } = useTranslation();
  const runner = usePracticeRunner(courseId, questions, roundId, progress);
  const { frameRef } = runner;

  // Move focus off a now-disabled option after grading so Enter advances instead of sticking.
  useEffect(() => {
    if (!runner.result) return;
    const active = document.activeElement;
    if (
      active === document.body ||
      (active instanceof Element && active.closest(PRACTICE_OPTION_SELECTOR) !== null)
    ) {
      frameRef.current?.focus({ preventScroll: true });
    }
  }, [runner.result, frameRef]);

  // The answer's explanation opens under the options, where the fixed bar would hide it. With
  // several parts there is no one place to bring into view, so the page stays where it is.
  const revealsOne = runner.question !== null && leafParts(runner.question.parts).length === 1;
  useEffect(() => {
    if (!runner.result || !revealsOne) return;
    const feedback = frameRef.current?.querySelector(PRACTICE_FEEDBACK_SELECTOR);
    if (feedback) scrollToElement(feedback);
  }, [runner.result, revealsOne, frameRef]);

  const { question } = runner;
  if (!question) {
    return (
      <div ref={frameRef} tabIndex={-1} className="kh-practice-question-frame">
        <PracticeEndScreen
          courseId={courseId}
          questions={questions.filter(({ id }) => runner.results[id])}
          planned={questions.length}
          results={runner.results}
          onRetryMissed={onRetryMissed}
          onRestart={onRestart}
          onExit={onExit}
        />
      </div>
    );
  }

  /** End the round early: on its results, or straight back when nothing was answered. */
  const stop = () => {
    if (Object.keys(runner.results).length > 0) {
      runner.finish();
      return;
    }
    clearRound(roundId);
    onExit?.();
  };

  return (
    <Stack className="kh-practice-session">
      <Group justify="space-between">
        <Text size="sm" c="dimmed" className="kh-figures">
          {t("practice.progress", { current: runner.position + 1, total: questions.length })}
        </Text>
        {onExit && (
          <UnstyledButton className="kh-text-action" onClick={stop}>
            {t("practice.stop")}
          </UnstyledButton>
        )}
      </Group>
      <Progress value={(runner.position / questions.length) * PERCENT} size="xs" aria-hidden />
      <div ref={frameRef} tabIndex={-1} className="kh-practice-question-frame">
        {isFlashcardQuestion(question) ? (
          <FlashcardQuestion
            key={question.id}
            question={question}
            chosen={runner.chosen}
            result={runner.result}
            sending={runner.sending}
            problem={runner.problem}
            onChoose={runner.pickChoice}
          />
        ) : (
          <QuestionCard
            // Remount per question so revealed solutions and uncontrolled state start clean.
            key={question.id}
            question={question}
            drafts={runner.drafts}
            result={runner.result}
            sending={runner.sending}
            savingTicks={runner.savingTicks}
            problem={runner.problem}
            onDraft={runner.updateDraft}
          />
        )}
      </div>
      <PracticeActionBar
        checked={runner.result !== null}
        canCheck={runner.canCheck}
        sending={runner.sending}
        needsRubricSave={runner.needsRubricSave}
        savingTicks={runner.savingTicks}
        isLast={runner.position + 1 >= questions.length}
        optionCount={runner.optionCount}
        onCheck={runner.submitCurrent}
        onSaveTicks={runner.saveRubricTicks}
        onNext={runner.next}
      />
    </Stack>
  );
}
