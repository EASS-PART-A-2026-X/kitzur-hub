/**
 * The header of one graded exam question: a toggle with its number, topic, state and points.
 */
import { Text, UnstyledButton } from "@mantine/core";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import type { MockExamQuestion, QuestionGradeResult } from "../../api/types";
import { formatPoints } from "../../lib/format";
import { dirOf } from "../../lib/text";

interface ExamQuestionResultHeadProps {
  question: MockExamQuestion;
  graded: QuestionGradeResult | undefined;
  expanded: boolean;
  needsGrading: boolean;
  /** Id of the collapsible body the toggle controls. */
  bodyId: string;
  toggleRef: Ref<HTMLButtonElement>;
  onToggle: () => void;
}

/**
 * Render the toggle. While rubric parts wait for grading it shows the points so far, never
 * "X of Y", which would read as points already lost.
 *
 * @param props The question, its result, its state and the toggle handler.
 * @returns The question header.
 */
export function ExamQuestionResultHead({
  question,
  graded,
  expanded,
  needsGrading,
  bodyId,
  toggleRef,
  onToggle,
}: ExamQuestionResultHeadProps) {
  const { t } = useTranslation();
  return (
    <header className="kh-result-question-head">
      <UnstyledButton
        ref={toggleRef}
        type="button"
        className="kh-result-question-toggle"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={onToggle}
      >
        <Text fw={600} className="kh-figures">
          {t("exams.mock.runner.question", { n: question.position })}
        </Text>
        <Text size="sm" className="kh-muted kh-truncate" dir={dirOf(question.topic)}>
          {question.topic}
        </Text>
        <span className={needsGrading ? "kh-tag kh-tag-accent" : "kh-tag"}>
          {t(
            needsGrading
              ? "exams.mock.results.questionNeedsGrading"
              : "exams.mock.results.questionDone",
          )}
        </span>
        {graded && (
          <span className="kh-figures kh-result-question-score">
            {needsGrading
              ? t("exams.mock.results.earnedSoFar", { earned: formatPoints(graded.earned_points) })
              : t("exams.mock.results.questionScore", {
                  earned: formatPoints(graded.earned_points),
                  max: formatPoints(graded.max_points),
                })}
          </span>
        )}
      </UnstyledButton>
    </header>
  );
}
