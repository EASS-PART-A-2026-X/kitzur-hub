/**
 * Dedicated flashcard UI for single-part multiple-choice practice questions.
 * Strips exam-style part headers and point tallies in favour of a focused study card with
 * crisp option tiles, verdict feedback, explanation and lecture moment link.
 */
import { Text, VisuallyHidden } from "@mantine/core";
import { IconCheck, IconX } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { QUESTION_SOURCE } from "../../api/generated";
import type { AttemptResult, GradingProblem, PracticeQuestion } from "../../api/types";
import { FLASHCARD_LETTERS, ICON_SIZE } from "../../config/constants";
import { ARIA_ATTR, FLASHCARD_OPTION_STATE } from "../../config/practice";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { PartRewatch } from "./PartRewatch";

interface FlashcardQuestionProps {
  question: PracticeQuestion;
  /** Currently picked option index before grading, or null. */
  chosen: number | null;
  /** The graded attempt once checked, or null before. */
  result: AttemptResult | null;
  /** True while the chosen answer is being graded by the server. */
  sending: boolean;
  /** Grading error returned by the server, if any. */
  problem: GradingProblem | null;
  /** Called when the student picks an option. */
  onChoose: (index: number) => void;
}

/**
 * Render one multiple-choice practice card; Check and Next live in the fixed bottom bar.
 *
 * @param props The single-part choice question, chosen option, result, problem and pick handler.
 * @returns The flashcard article.
 */
export function FlashcardQuestion({
  question,
  chosen,
  result,
  sending,
  problem,
  onChoose,
}: FlashcardQuestionProps) {
  const { t } = useTranslation();
  const part = question.parts[0];
  const options = part.options ?? [];
  const partResult = result?.part_results.find((item) => item.part_id === part.id) ?? null;
  const locked = sending || result !== null;
  const error = problem?.part_id === part.id ? t(`practice.gradingError.${problem.code}`) : null;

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

      <fieldset className="kh-flashcard-options" data-choice-part-id={part.id}>
        <VisuallyHidden component="legend">{t("practice.options")}</VisuallyHidden>
        {options.map((option, index) => {
          const isCorrect = partResult?.correct_index === index;
          const isWrongPick = partResult !== null && chosen === index && !isCorrect;
          const picked = chosen === index;
          const letter = FLASHCARD_LETTERS[index] ?? String(index + 1);
          const state = isCorrect
            ? FLASHCARD_OPTION_STATE.CORRECT
            : isWrongPick
              ? FLASHCARD_OPTION_STATE.WRONG
              : picked
                ? FLASHCARD_OPTION_STATE.PICKED
                : FLASHCARD_OPTION_STATE.IDLE;
          return (
            <button
              key={`${part.id}-${option}`}
              type="button"
              className="kh-fc-option"
              data-state={state}
              data-practice-option={ARIA_ATTR.TRUE}
              data-option-index={index}
              aria-pressed={picked}
              disabled={locked}
              onClick={() => onChoose(index)}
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

      {partResult && (
        <footer
          className="kh-flashcard-feedback"
          data-practice-feedback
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
          <PartRewatch
            courseId={question.course_id}
            grounding={partResult.grounding ?? part.grounding}
          />
        </footer>
      )}
    </article>
  );
}
