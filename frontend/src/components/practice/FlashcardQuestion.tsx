/**
 * Dedicated flashcard UI for single-part multiple-choice practice questions.
 * Strips exam-style part headers and point tallies in favour of a focused study card with
 * crisp option tiles, instant verdict feedback, explanation and lecture rewatch link.
 */
import { Button, Text, VisuallyHidden } from "@mantine/core";
import { IconCheck, IconX } from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ANSWER_TYPE, QUESTION_SOURCE } from "../../api/generated";
import type { AttemptResult, GradingProblem, PartAnswer, PracticeQuestion } from "../../api/types";
import { FLASHCARD_LETTERS, ICON_SIZE } from "../../config/constants";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { PartRewatch } from "./PartRewatch";

interface FlashcardQuestionProps {
  question: PracticeQuestion;
  /** The graded attempt once checked, or null before. */
  result: AttemptResult | null;
  /** True while the chosen answer is being graded by the server. */
  sending: boolean;
  /** Grading error returned by the server, if any. */
  problem: GradingProblem | null;
  onSubmit: (answers: PartAnswer[]) => void;
  /** Called when the student picks a different option, clearing a stale error. */
  onEdit: () => void;
}

/**
 * Render one multiple-choice practice card in a clean Night Studio flashcard layout.
 *
 * @param props The single-part choice question, its result, problem and submit handler.
 * @returns The flashcard article.
 */
export function FlashcardQuestion({
  question,
  result,
  sending,
  problem,
  onSubmit,
  onEdit,
}: FlashcardQuestionProps) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<number | null>(null);
  const part = question.parts[0];
  const options = part.options ?? [];
  const partResult = result?.part_results.find((item) => item.part_id === part.id) ?? null;
  const locked = sending || result !== null;
  const error = problem?.part_id === part.id ? t(`practice.gradingError.${problem.code}`) : null;

  /** Select an option before checking. */
  const pick = (index: number) => {
    onEdit();
    setChosen(index);
  };

  /** Submit the chosen option to the server for grading. */
  const submit = () => {
    if (chosen === null) return;
    onSubmit([{ answer_type: ANSWER_TYPE.CHOICE, part_id: part.id, chosen_index: chosen }]);
  };

  return (
    <article className="kh-flashcard" data-testid="flashcard-question">
      <header className="kh-flashcard-meta">
        {question.topic && (
          <Text size="sm" className="kh-muted" dir={dirOf(question.topic)}>
            {question.topic}
          </Text>
        )}
        {question.source !== QUESTION_SOURCE.MANUAL && (
          <span className="kh-tag kh-tag-accent">{t(`practice.sources.${question.source}`)}</span>
        )}
      </header>

      <Text component="h2" className="kh-flashcard-prompt" dir={dirOf(question.prompt)}>
        <FormulaText>{question.prompt}</FormulaText>
      </Text>

      <fieldset className="kh-flashcard-options">
        <VisuallyHidden component="legend">{t("practice.options")}</VisuallyHidden>
        {options.map((option, index) => {
          const isCorrect = partResult?.correct_index === index;
          const isWrongPick = partResult !== null && chosen === index && !isCorrect;
          const picked = chosen === index;
          const letter = FLASHCARD_LETTERS[index] ?? String(index + 1);
          const state = isCorrect ? "correct" : isWrongPick ? "wrong" : picked ? "picked" : "idle";
          return (
            <button
              key={`${part.id}-${option}`}
              type="button"
              className="kh-fc-option"
              data-state={state}
              aria-pressed={picked}
              disabled={locked}
              onClick={() => pick(index)}
            >
              <span className="kh-fc-badge" aria-hidden>
                {isCorrect ? (
                  <IconCheck size={ICON_SIZE.MENU} />
                ) : isWrongPick ? (
                  <IconX size={ICON_SIZE.MENU} />
                ) : (
                  letter
                )}
              </span>
              {isCorrect && <VisuallyHidden>{t("practice.right")}</VisuallyHidden>}
              {isWrongPick && <VisuallyHidden>{t("practice.wrong")}</VisuallyHidden>}
              <span className="kh-fc-option-text" dir={dirOf(option)}>
                <FormulaText>{option}</FormulaText>
              </span>
            </button>
          );
        })}
      </fieldset>

      {error && (
        <Text size="sm" className="kh-error" role="alert">
          {error}
        </Text>
      )}

      {!result && (
        <div className="kh-flashcard-actions">
          <Button disabled={chosen === null} loading={sending} onClick={submit}>
            {t("practice.check")}
          </Button>
        </div>
      )}

      {partResult && (
        <footer
          className="kh-flashcard-feedback"
          data-correct={partResult.correct ? "true" : "false"}
        >
          <div className="kh-fc-verdict">
            <span className="kh-fc-verdict-icon" aria-hidden>
              {partResult.correct ? (
                <IconCheck size={ICON_SIZE.TEXT} />
              ) : (
                <IconX size={ICON_SIZE.TEXT} />
              )}
            </span>
            <Text fw={600} size="md">
              {partResult.correct ? t("practice.flashcardRight") : t("practice.flashcardWrong")}
            </Text>
          </div>
          {partResult.explanation && (
            <Text className="kh-fc-explanation" dir={dirOf(partResult.explanation)}>
              <FormulaText>{partResult.explanation}</FormulaText>
            </Text>
          )}
          <PartRewatch courseId={question.course_id} grounding={part.grounding} />
        </footer>
      )}
    </article>
  );
}
