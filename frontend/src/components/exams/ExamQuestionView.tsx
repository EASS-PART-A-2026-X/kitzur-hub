/**
 * One exam question while it is being taken: stem, sticky/reachable stimuli, parts, and
 * "solved on paper" toggles for rubric parts.
 */
import { Checkbox, Text } from "@mantine/core";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { CHOICE_MODE } from "../../api/generated";
import type { GradingProblem, MockExamQuestion } from "../../api/types";
import type { ExamPartDraft } from "../../lib/examDraft";
import { partStimuliFor } from "../../lib/examResults";
import { formatPoints } from "../../lib/format";
import { isTraversalPart, questionProgress } from "../../lib/mockExam";
import { rubricParts } from "../../lib/practice";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { PartCard } from "../practice/PartCard";
import { ExamPartStimuliToggle } from "./ExamPartStimuliToggle";
import { ExamStimuliBlock } from "./ExamStimuliBlock";

interface ExamQuestionViewProps {
  question: MockExamQuestion;
  /** The question's drafts by part id. */
  drafts: Record<string, ExamPartDraft>;
  /** The part of this question the server could not grade, or null. */
  problem: GradingProblem | null;
  onDraft: (partId: string, change: Partial<ExamPartDraft>) => void;
  /** The question block, focused when the student moves to it. */
  ref?: Ref<HTMLElement>;
}

/**
 * The question block. When stimuli exist they sit in a sticky column beside the parts on wide
 * screens, and each part offers a collapsible stimulus viewer on phones. Rubric leaves offer
 * a "solved on paper" toggle persisted in browser draft state.
 *
 * @param props The question, its drafts, its grading problem and the draft handler.
 * @returns The question.
 */
export function ExamQuestionView({
  question,
  drafts,
  problem,
  onDraft,
  ref,
}: ExamQuestionViewProps) {
  const { t } = useTranslation();
  const progress = questionProgress(question, drafts);
  const hasStimuli = question.shared_stimuli.length > 0 || question.stimuli.length > 0;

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
      <div className={hasStimuli ? "kh-exam-question-split" : "kh-exam-parts-col"}>
        {hasStimuli && (
          <aside className="kh-exam-stimuli-sticky">
            <ExamStimuliBlock question={question} />
          </aside>
        )}
        <div className="kh-exam-parts-col">
          {question.parts.map((part) => {
            const paperLeaves = rubricParts([part]);
            const stimuli = partStimuliFor(question, part);
            return (
              <div key={part.id} className="kh-exam-part-wrap">
                <PartCard
                  part={part}
                  drafts={drafts}
                  results={null}
                  problem={problem}
                  disabled={false}
                  ticksLocked
                  rubricNote={t("exams.mock.runner.rubricNote")}
                  onDraft={onDraft}
                />
                {isTraversalPart(question, part) && (
                  <Text size="sm" className="kh-muted">
                    {t("exams.mock.runner.traversalOrder")}
                  </Text>
                )}
                {paperLeaves.length > 0 && (
                  <div className="kh-paper-done-list">
                    {paperLeaves.map((leaf) => (
                      <Checkbox
                        key={leaf.id}
                        checked={drafts[leaf.id]?.paperDone === true}
                        onChange={(event) =>
                          onDraft(leaf.id, { paperDone: event.currentTarget.checked })
                        }
                        label={
                          paperLeaves.length > 1
                            ? t("exams.mock.runner.solvedOnPaperPart", { label: leaf.label })
                            : t("exams.mock.runner.solvedOnPaper")
                        }
                      />
                    ))}
                  </div>
                )}
                <ExamPartStimuliToggle stimuli={stimuli} />
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
