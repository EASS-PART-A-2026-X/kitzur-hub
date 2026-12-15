/**
 * One exam question while it is being taken: its stem, shared and own stimuli, and parts,
 * drawn with the practice components.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { CHOICE_MODE } from "../../api/generated";
import type { GradingProblem, MockExamQuestion } from "../../api/types";
import { formatPoints } from "../../lib/format";
import { questionProgress } from "../../lib/mockExam";
import type { PartDraft } from "../../lib/practice";
import { dirOf } from "../../lib/text";
import { PartCard } from "../practice/PartCard";
import { StimulusView } from "../practice/StimulusView";

interface ExamQuestionViewProps {
  question: MockExamQuestion;
  /** The question's drafts by part id. */
  drafts: Record<string, PartDraft>;
  /** The part of this question the server could not grade, or null. */
  problem: GradingProblem | null;
  onDraft: (partId: string, change: Partial<PartDraft>) => void;
}

/**
 * The question block. Rubric parts show a note instead of an input: they are solved on paper
 * and ticked against the model solution after submitting.
 *
 * @param props The question, its drafts, its grading problem and the draft handler.
 * @returns The question.
 */
export function ExamQuestionView({ question, drafts, problem, onDraft }: ExamQuestionViewProps) {
  const { t } = useTranslation();
  const progress = questionProgress(question, drafts);
  return (
    <section
      className="kh-exam-question"
      aria-label={t("exams.mock.runner.question", { n: question.position })}
    >
      <header className="kh-exam-question-head">
        <Text fw={600} className="kh-figures">
          {t("exams.mock.runner.question", { n: question.position })}
        </Text>
        <Text size="sm" className="kh-muted" dir={dirOf(question.topic)}>
          {question.topic}
        </Text>
        {question.choice_mode === CHOICE_MODE.CHOOSE_K ? (
          <span className="kh-tag kh-tag-accent">
            {t("exams.mock.runner.chooseK", {
              k: progress.required,
              n: question.parts.length,
              answered: progress.answered,
            })}
          </span>
        ) : (
          <span className="kh-figures kh-muted">
            {t("exams.mock.runner.points", { points: formatPoints(question.points) })}
          </span>
        )}
      </header>
      <Text size="lg" fw={500} className="kh-pre-wrap" dir={dirOf(question.prompt)}>
        {question.prompt}
      </Text>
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
      {question.parts.map((part) => (
        <PartCard
          key={part.id}
          part={part}
          drafts={drafts}
          results={null}
          problem={problem}
          disabled={false}
          ticksLocked
          rubricNote={t("exams.mock.runner.rubricNote")}
          onDraft={onDraft}
        />
      ))}
    </section>
  );
}
