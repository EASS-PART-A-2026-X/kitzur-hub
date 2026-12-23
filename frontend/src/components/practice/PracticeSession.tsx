/**
 * An active practice session: one question at a time with a fixed bottom action bar and keyboard
 * shortcuts, followed by an end screen that lists missed questions and retries them.
 */
import { Group, Progress, Stack, Text, UnstyledButton } from "@mantine/core";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import type { PracticeQuestion } from "../../api/types";
import { PERCENT } from "../../config/constants";
import { PRACTICE_OPTION_SELECTOR } from "../../config/practice";
import { useTopOnChange } from "../../hooks/useTopOnChange";
import { isFlashcardQuestion } from "../../lib/practice";
import { FlashcardQuestion } from "./FlashcardQuestion";
import { PracticeActionBar } from "./PracticeActionBar";
import { PracticeEndScreen } from "./PracticeEndScreen";
import { QuestionCard } from "./QuestionCard";
import { usePracticeRunner } from "./usePracticeRunner";

interface PracticeSessionProps {
  courseId: number;
  questions: PracticeQuestion[];
  onRetryMissed: (questionIds: number[]) => void;
  onRestart: () => void;
  onExit: () => void;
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
  onRetryMissed,
  onRestart,
  onExit,
}: PracticeSessionProps) {
  const { t } = useTranslation();
  const runner = usePracticeRunner(courseId, questions);
  const focusRef = useTopOnChange<HTMLDivElement>(runner.position);

  // Move focus off a now-disabled option after grading so Enter advances instead of sticking.
  useEffect(() => {
    if (!runner.result) return;
    const active = document.activeElement;
    if (
      active === document.body ||
      (active instanceof Element && active.closest(PRACTICE_OPTION_SELECTOR) !== null)
    ) {
      focusRef.current?.focus({ preventScroll: true });
    }
  }, [runner.result, focusRef]);

  if (questions.length === 0) {
    return (
      <Stack gap="xs" align="flex-start">
        <Text c="dimmed">{t("practice.noQuestions")}</Text>
        <UnstyledButton className="kh-text-action" onClick={onExit}>
          {t("practice.back")}
        </UnstyledButton>
      </Stack>
    );
  }

  const { question } = runner;
  if (!question) {
    return (
      <div ref={focusRef} tabIndex={-1} className="kh-practice-question-frame">
        <PracticeEndScreen
          courseId={courseId}
          questions={questions}
          results={runner.results}
          onRetryMissed={onRetryMissed}
          onRestart={onRestart}
          onExit={onExit}
        />
      </div>
    );
  }

  return (
    <Stack className="kh-practice-session">
      <Group justify="space-between">
        <Text size="sm" c="dimmed" className="kh-figures">
          {t("practice.progress", { current: runner.position + 1, total: questions.length })}
        </Text>
        <UnstyledButton className="kh-text-action" onClick={onExit}>
          {t("practice.stop")}
        </UnstyledButton>
      </Group>
      <Progress value={(runner.position / questions.length) * PERCENT} size="xs" aria-hidden />
      <div ref={focusRef} tabIndex={-1} className="kh-practice-question-frame">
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
            onEdit={runner.clearError}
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
        hasChoiceShortcuts={runner.hasChoiceShortcuts}
        onCheck={runner.submitCurrent}
        onSaveTicks={runner.saveRubricTicks}
        onNext={runner.advance}
      />
    </Stack>
  );
}
