/**
 * Shared and question-specific stimuli of one mock exam question, used in both the timed
 * runner and the graded results view.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { MockExamQuestion } from "../../api/types";
import { StimulusView } from "../practice/StimulusView";

interface ExamStimuliBlockProps {
  question: MockExamQuestion;
}

/**
 * Render inherited shared stimuli with their source-question label, then the question's own
 * stimuli.
 *
 * @param props The mock exam question.
 * @returns The stimuli blocks, or nothing when the question has no stimuli.
 */
export function ExamStimuliBlock({ question }: ExamStimuliBlockProps) {
  const { t } = useTranslation();
  return (
    <>
      {question.shared_stimuli.length > 0 && (
        <div className="kh-stimuli kh-stimuli-shared">
          {question.shared_stimulus_from_position !== null && (
            <Text size="sm" className="kh-muted">
              {t("exams.mock.runner.shared", { n: question.shared_stimulus_from_position })}
            </Text>
          )}
          {question.shared_stimuli.map((stimulus) => (
            <StimulusView key={stimulus.id} stimulus={stimulus} />
          ))}
        </div>
      )}
      {question.stimuli.length > 0 && (
        <div className="kh-stimuli">
          {question.stimuli.map((stimulus) => (
            <StimulusView key={stimulus.id} stimulus={stimulus} />
          ))}
        </div>
      )}
    </>
  );
}
