/**
 * End screen of a practice session: shows the score once, lists missed questions with their
 * lecture moments and questions still waiting for self-grading, and leads with retrying the
 * misses (or a new round when none were missed).
 */
import { Button, Group, Stack, Text, Title } from "@mantine/core";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { AttemptResult, PracticeQuestion } from "../../api/types";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { PartRewatch } from "./PartRewatch";
import { awaitsSelfGrading, missedGroundings } from "./practiceSessionHelpers";

interface PracticeEndScreenProps {
  courseId: number;
  /** The questions the student answered. */
  questions: PracticeQuestion[];
  /** How many questions the round had; more than `questions` when it was stopped early. */
  planned: number;
  results: Record<number, AttemptResult>;
  /** Start a round containing only the missed question ids. */
  onRetryMissed: (questionIds: number[]) => void;
  /** Start a fresh round with the current filters. */
  onRestart: () => void;
  /** Return to the setup screen; omit where there is none. */
  onExit?: () => void;
}

interface QuestionListProps {
  title: string;
  questions: PracticeQuestion[];
  /** Shown under a question's prompt. */
  renderExtra?: (question: PracticeQuestion) => ReactNode;
}

/**
 * A titled list of the round's questions.
 *
 * @param props Title, questions and optional content per question.
 * @returns The section.
 */
function QuestionList({ title, questions, renderExtra }: QuestionListProps) {
  return (
    <section className="kh-practice-missed" aria-label={title}>
      <Title order={3} size="md">
        {title}
      </Title>
      <ul className="kh-practice-missed-list">
        {questions.map((question) => (
          <li key={question.id} className="kh-practice-missed-item">
            {question.topic && (
              <Text size="sm" className="kh-muted" dir={dirOf(question.topic)}>
                {question.topic}
              </Text>
            )}
            <Text fw={500} dir={dirOf(question.prompt)}>
              <FormulaText>{question.prompt}</FormulaText>
            </Text>
            {renderExtra?.(question)}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Show the single score summary, any missed questions with their lecture moments, and next steps.
 *
 * @param props Session questions, graded results and action handlers.
 * @returns The end screen.
 */
export function PracticeEndScreen({
  courseId,
  questions,
  planned,
  results,
  onRetryMissed,
  onRestart,
  onExit,
}: PracticeEndScreenProps) {
  const { t } = useTranslation();
  const correct = questions.filter((question) => results[question.id]?.correct).length;
  const awaiting = questions.filter((question) =>
    awaitsSelfGrading(question, results[question.id]),
  );
  const missed = questions.filter(
    (question) => !results[question.id]?.correct && !awaiting.includes(question),
  );

  return (
    <Stack className="kh-practice-end" align="flex-start" gap="lg">
      <Stack gap="xs">
        <Title order={2}>{t("practice.done")}</Title>
        <Text size="lg" className="kh-figures">
          {t("practice.score", { correct, total: questions.length })}
        </Text>
        {questions.length < planned && (
          <Text className="kh-figures kh-muted">
            {t("practice.stoppedEarly", { answered: questions.length, planned })}
          </Text>
        )}
      </Stack>

      {missed.length > 0 && (
        <QuestionList
          title={t("practice.missedTitle")}
          questions={missed}
          renderExtra={(question) =>
            missedGroundings(question, results[question.id]).map((grounding) => (
              <PartRewatch
                key={`${grounding.lecture_id}:${grounding.segment_index}`}
                courseId={courseId}
                grounding={grounding}
              />
            ))
          }
        />
      )}
      {awaiting.length > 0 && (
        <QuestionList title={t("practice.awaitingTitle")} questions={awaiting} />
      )}

      <Group className="kh-practice-end-actions" gap="sm">
        {missed.length > 0 ? (
          <>
            <Button
              variant="filled"
              onClick={() => onRetryMissed(missed.map((question) => question.id))}
            >
              {t("practice.retryMissed", { count: missed.length })}
            </Button>
            <Button variant="default" onClick={onRestart}>
              {t("practice.again")}
            </Button>
            {onExit && (
              <Button variant="subtle" onClick={onExit}>
                {t("practice.back")}
              </Button>
            )}
          </>
        ) : (
          <>
            <Button variant="filled" onClick={onRestart}>
              {t("practice.again")}
            </Button>
            {onExit && (
              <Button variant="default" onClick={onExit}>
                {t("practice.back")}
              </Button>
            )}
          </>
        )}
      </Group>
    </Stack>
  );
}
