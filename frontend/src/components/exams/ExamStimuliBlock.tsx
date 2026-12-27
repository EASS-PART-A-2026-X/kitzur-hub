/**
 * Shared and question-specific stimuli of one mock exam question, used in both the timed
 * runner and the graded results view.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { MockExamQuestion, Stimulus } from "../../api/types";
import { StimulusView } from "../practice/StimulusView";

interface ExamStimuliBlockProps {
  question: MockExamQuestion;
  /** The question's stimuli to show; all of them when not given. */
  only?: readonly Stimulus[];
}

/**
 * Render inherited shared stimuli with their source-question label, then the question's own
 * stimuli.
 *
 * @param props The mock exam question, and which of its stimuli to show.
 * @returns The stimuli blocks, or nothing when there are none to show.
 */
export function ExamStimuliBlock({ question, only }: ExamStimuliBlockProps) {
  const { t } = useTranslation();
  const shown = new Set(only ?? [...question.shared_stimuli, ...question.stimuli]);
  const shared = question.shared_stimuli.filter((stimulus) => shown.has(stimulus));
  const own = question.stimuli.filter((stimulus) => shown.has(stimulus));
  return (
    <>
      {shared.length > 0 && (
        <div className="kh-stimuli kh-stimuli-shared">
          {question.shared_stimulus_from_position !== null && (
            <Text size="sm" className="kh-muted">
              {t("exams.mock.runner.shared", { n: question.shared_stimulus_from_position })}
            </Text>
          )}
          {shared.map((stimulus) => (
            <StimulusView key={stimulus.id} stimulus={stimulus} />
          ))}
        </div>
      )}
      {own.length > 0 && (
        <div className="kh-stimuli">
          {own.map((stimulus) => (
            <StimulusView key={stimulus.id} stimulus={stimulus} />
          ))}
        </div>
      )}
    </>
  );
}
