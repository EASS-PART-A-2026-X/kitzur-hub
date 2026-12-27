/**
 * One exam question while it is being taken: stem, the data all of it uses, and its parts.
 */
import { Text } from "@mantine/core";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { CHOICE_MODE } from "../../api/generated";
import type { GradingProblem, MockExamQuestion } from "../../api/types";
import type { ExamPartDraft } from "../../lib/examDraft";
import { generalStimuli, namedStimuli } from "../../lib/examResults";
import { formatPoints } from "../../lib/format";
import { questionProgress } from "../../lib/mockExam";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { ExamPartRow } from "./ExamPartRow";
import { ExamStimuliBlock } from "./ExamStimuliBlock";

interface ExamQuestionViewProps {
  question: MockExamQuestion;
  /** The question's drafts by part id. */
  drafts: Record<string, ExamPartDraft>;
  /** The answers of this question the server could not read. */
  problems: readonly GradingProblem[];
  onDraft: (partId: string, change: Partial<ExamPartDraft>) => void;
  /** Called when the student leaves a typed answer. */
  onAnswerBlur: () => void;
  /** The question block, focused when the student moves to it. */
  ref?: Ref<HTMLElement>;
}

/**
 * The question block. When the parts name their data, each part has its own beside it, and data
 * no part names comes first. Otherwise all the data sits in one sticky column beside the parts.
 *
 * @param props The question, its drafts, its unreadable answers and the handlers.
 * @returns The question.
 */
export function ExamQuestionView({
  question,
  drafts,
  problems,
  onDraft,
  onAnswerBlur,
  ref,
}: ExamQuestionViewProps) {
  const { t } = useTranslation();
  const progress = questionProgress(question, drafts);
  const general = generalStimuli(question);
  const hasStimuli = question.shared_stimuli.length > 0 || question.stimuli.length > 0;
  // Once any part names its data, each part stands beside its own.
  const sideBySide = question.parts.some((part) => namedStimuli(question, part).length > 0);

  return (
    <section
      ref={ref}
      tabIndex={-1}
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
              k: question.choose_k ?? question.parts.length,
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
        <FormulaText>{question.prompt}</FormulaText>
      </Text>
      {sideBySide && general.length > 0 && <ExamStimuliBlock question={question} only={general} />}
      <div className={hasStimuli && !sideBySide ? "kh-exam-question-split" : "kh-exam-parts-col"}>
        {hasStimuli && !sideBySide && (
          <aside className="kh-exam-stimuli-sticky">
            <ExamStimuliBlock question={question} />
          </aside>
        )}
        <div className="kh-exam-parts-col">
          {question.parts.map((part) => (
            <ExamPartRow
              key={part.id}
              question={question}
              part={part}
              sideBySide={sideBySide}
              drafts={drafts}
              problems={problems}
              onDraft={onDraft}
              onAnswerBlur={onAnswerBlur}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
