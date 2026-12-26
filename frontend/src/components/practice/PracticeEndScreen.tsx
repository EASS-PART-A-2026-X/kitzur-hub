/**
 * End screen of a practice session: shows the score once, lists missed questions with their
 * lecture moments, and leads with retrying the misses (or a new round when none were missed).
 */
import { Button, Group, Stack, Text, Title } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { AttemptResult, PracticeQuestion } from "../../api/types";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { PartRewatch } from "./PartRewatch";
import { missedGroundings } from "./practiceSessionHelpers";

interface PracticeEndScreenProps {
  courseId: number;
  questions: PracticeQuestion[];
  results: Record<number, AttemptResult>;
  /** Start a round containing only the missed question ids. */
  onRetryMissed: (questionIds: number[]) => void;
  /** Start a fresh round with the current filters. */
  onRestart: () => void;
  /** Return to the setup screen; omit where there is none. */
  onExit?: () => void;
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
  results,
  onRetryMissed,
  onRestart,
  onExit,
}: PracticeEndScreenProps) {
  const { t } = useTranslation();
  const correct = questions.filter((question) => results[question.id]?.correct).length;
  const missed = questions.filter((question) => !results[question.id]?.correct);

  return (
    <Stack className="kh-practice-end" align="flex-start" gap="lg">
      <Stack gap="xs">
        <Title order={2}>{t("practice.done")}</Title>
        <Text size="lg" className="kh-figures">
          {t("practice.score", { correct, total: questions.length })}
        </Text>
      </Stack>

      {missed.length > 0 && (
        <section className="kh-practice-missed" aria-label={t("practice.missedTitle")}>
          <Title order={3} size="md">
            {t("practice.missedTitle")}
          </Title>
          <ul className="kh-practice-missed-list">
            {missed.map((question) => {
              const moments = missedGroundings(question, results[question.id]);
              return (
                <li key={question.id} className="kh-practice-missed-item">
                  {question.topic && (
                    <Text size="sm" className="kh-muted" dir={dirOf(question.topic)}>
                      {question.topic}
                    </Text>
                  )}
                  <Text fw={500} dir={dirOf(question.prompt)}>
                    <FormulaText>{question.prompt}</FormulaText>
                  </Text>
                  {moments.map((grounding) => (
                    <PartRewatch
                      key={`${grounding.lecture_id}:${grounding.segment_index}`}
                      courseId={courseId}
                      grounding={grounding}
                    />
                  ))}
                </li>
              );
            })}
          </ul>
        </section>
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
