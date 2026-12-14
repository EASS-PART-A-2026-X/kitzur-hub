/**
 * One practice question: multiple choice graded by the server, or a self-graded flashcard.
 */
import { Button, Group, Stack, Text } from "@mantine/core";
import { IconCheck, IconX } from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { QUESTION_TYPE } from "../../api/generated";
import type { AttemptCreate, AttemptResult, PracticeQuestion } from "../../api/types";
import { ICON_SIZE } from "../../config/constants";
import { dirOf } from "../../lib/text";

interface QuestionCardProps {
  question: PracticeQuestion;
  /** The graded result once answered, or null before. */
  result: AttemptResult | null;
  /** True while the answer is being sent. */
  sending: boolean;
  onAnswer: (answer: AttemptCreate) => void;
}

/**
 * Render the question in its current state: unanswered, sending, or graded.
 *
 * @param props The question, its result and the answer handler.
 * @returns The question block.
 */
export function QuestionCard({ question, result, sending, onAnswer }: QuestionCardProps) {
  return (
    <Stack mt="md">
      <Text fw={600} size="xl" dir={dirOf(question.prompt)}>
        {question.prompt}
      </Text>
      {question.type === QUESTION_TYPE.MCQ ? (
        <MultipleChoice question={question} result={result} sending={sending} onAnswer={onAnswer} />
      ) : (
        <Flashcard question={question} result={result} sending={sending} onAnswer={onAnswer} />
      )}
      {result?.explanation && (
        <Text className="kh-answer" dir={dirOf(result.explanation)}>
          {result.explanation}
        </Text>
      )}
    </Stack>
  );
}

/**
 * Four options. After grading, the right one is outlined bright and a wrong pick turns red.
 *
 * @param props See QuestionCardProps.
 * @returns The option buttons.
 */
function MultipleChoice({ question, result, sending, onAnswer }: QuestionCardProps) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<number | null>(null);
  return (
    <Stack gap="xs" role="group" aria-label={t("practice.options")}>
      {question.options.map((option, index) => {
        const isCorrect = result?.correct_index === index;
        const isWrongPick = result !== null && chosen === index && !isCorrect;
        return (
          <Button
            // The backend guarantees distinct options, so the text is a stable key.
            key={`${question.id}-${option}`}
            variant="default"
            className={
              isCorrect ? "kh-option-correct" : isWrongPick ? "kh-option-wrong" : undefined
            }
            justify="flex-start"
            h="auto"
            py="xs"
            disabled={result !== null || sending}
            loading={sending && chosen === index}
            leftSection={
              isCorrect ? (
                <IconCheck size={ICON_SIZE.TEXT} />
              ) : isWrongPick ? (
                <IconX size={ICON_SIZE.TEXT} />
              ) : null
            }
            onClick={() => {
              setChosen(index);
              onAnswer({ chosen_index: index });
            }}
            classNames={{ label: "kh-wrap-label" }}
          >
            <span dir={dirOf(option)}>{option}</span>
          </Button>
        );
      })}
    </Stack>
  );
}

/**
 * Prompt, then the answer on request, then "knew it" / "didn't know".
 *
 * @param props See QuestionCardProps.
 * @returns The flashcard body.
 */
function Flashcard({ question, result, sending, onAnswer }: QuestionCardProps) {
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);
  if (!revealed) {
    return (
      <Button variant="default" className="kh-self-start" onClick={() => setRevealed(true)}>
        {t("practice.reveal")}
      </Button>
    );
  }
  return (
    <Stack>
      <Text className="kh-answer" dir={dirOf(question.answer)}>
        {question.answer}
      </Text>
      {result === null ? (
        <Group>
          <Button variant="default" loading={sending} onClick={() => onAnswer({ knew: true })}>
            {t("practice.knew")}
          </Button>
          <Button variant="default" disabled={sending} onClick={() => onAnswer({ knew: false })}>
            {t("practice.didNotKnow")}
          </Button>
        </Group>
      ) : (
        <Text className={result.correct ? undefined : "kh-error"} fw={500}>
          {t(result.correct ? "practice.markedKnown" : "practice.markedUnknown")}
        </Text>
      )}
    </Stack>
  );
}
