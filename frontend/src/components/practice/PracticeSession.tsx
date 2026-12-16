/**
 * An active practice session: one question at a time, then the score.
 */
import { Button, Group, Progress, Stack, Text, Title, UnstyledButton } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { gradingProblemOf } from "../../api/errors";
import type { AttemptResult, PracticeQuestion } from "../../api/types";
import { PERCENT } from "../../config/constants";
import { useNotify } from "../../hooks/useNotify";
import { useAnswerQuestion, useSaveRubric } from "../../hooks/usePractice";
import { formatPoints } from "../../lib/format";
import { isFlashcardQuestion } from "../../lib/practice";
import { FlashcardQuestion } from "./FlashcardQuestion";
import { QuestionCard } from "./QuestionCard";

interface PracticeSessionProps {
  courseId: number;
  questions: PracticeQuestion[];
  onRestart: () => void;
  onExit: () => void;
}

/**
 * Walk through the session's questions one by one, then show the score.
 *
 * @param props Questions and navigation handlers.
 * @returns The current question or the final score.
 */
export function PracticeSession({ courseId, questions, onRestart, onExit }: PracticeSessionProps) {
  const { t } = useTranslation();
  const notify = useNotify();
  const answer = useAnswerQuestion(courseId);
  const saveTicks = useSaveRubric(courseId);
  const [position, setPosition] = useState(0);
  const [results, setResults] = useState<Record<number, AttemptResult>>({});

  /**
   * Keep a graded attempt for its question.
   *
   * @param graded The attempt as the server graded it.
   */
  const keep = (graded: AttemptResult) =>
    setResults((all) => ({ ...all, [graded.question_id]: graded }));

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

  if (position >= questions.length) {
    const graded = Object.values(results);
    const correct = graded.filter((r) => r.correct).length;
    const earned = graded.reduce((sum, r) => sum + r.earned_points, 0);
    const max = graded.reduce((sum, r) => sum + r.max_points, 0);
    return (
      <Stack align="flex-start">
        <Title order={2}>{t("practice.done")}</Title>
        <Text size="lg">{t("practice.score", { correct, total: questions.length })}</Text>
        <Text className="kh-figures">
          {t("practice.sessionPoints", { earned: formatPoints(earned), max: formatPoints(max) })}
        </Text>
        <Group>
          <Button onClick={onRestart}>{t("practice.again")}</Button>
          <Button variant="default" onClick={onExit}>
            {t("practice.back")}
          </Button>
        </Group>
      </Stack>
    );
  }

  const question = questions[position];
  const result = results[question.id] ?? null;
  return (
    <Stack>
      <Group justify="space-between">
        <Text size="sm" c="dimmed" className="kh-figures">
          {t("practice.progress", { current: position + 1, total: questions.length })}
        </Text>
        <UnstyledButton className="kh-text-action" onClick={onExit}>
          {t("practice.stop")}
        </UnstyledButton>
      </Group>
      <Progress value={(position / questions.length) * PERCENT} size="xs" aria-hidden />
      {isFlashcardQuestion(question) ? (
        <FlashcardQuestion
          key={question.id}
          question={question}
          result={result}
          sending={answer.isPending}
          problem={gradingProblemOf(answer.error)}
          onEdit={answer.reset}
          onSubmit={(answers) =>
            answer.mutate(
              { questionId: question.id, answer: { answers } },
              {
                onSuccess: keep,
                onError: (error) => {
                  if (!gradingProblemOf(error)) notify.error(error);
                },
              },
            )
          }
        />
      ) : (
        <QuestionCard
          // Remount per question so drafts and revealed solutions start empty.
          key={question.id}
          question={question}
          result={result}
          sending={answer.isPending}
          savingTicks={saveTicks.isPending}
          problem={gradingProblemOf(answer.error)}
          onEdit={answer.reset}
          onSubmit={(answers) =>
            answer.mutate(
              { questionId: question.id, answer: { answers } },
              {
                onSuccess: keep,
                onError: (error) => {
                  // A grading problem is shown on its part; anything else gets the usual toast.
                  if (!gradingProblemOf(error)) notify.error(error);
                },
              },
            )
          }
          onSaveTicks={(rubric) =>
            result &&
            saveTicks.mutate(
              { attemptId: result.id, update: { rubric } },
              { onSuccess: keep, onError: notify.error },
            )
          }
        />
      )}
      {result && (
        <Button onClick={() => setPosition((p) => p + 1)} className="kh-self-end">
          {position + 1 < questions.length ? t("practice.next") : t("practice.finish")}
        </Button>
      )}
    </Stack>
  );
}
