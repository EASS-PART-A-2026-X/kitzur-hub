/**
 * One part of an exam question while it is being taken: its own data beside it, the answer
 * input, and "solved on paper" toggles for its rubric leaves.
 */
import { Checkbox, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { GradingProblem, MockExamQuestion, PracticePart } from "../../api/types";
import type { ExamPartDraft } from "../../lib/examDraft";
import { namedStimuli, partStimuliFor } from "../../lib/examResults";
import { isTraversalPart } from "../../lib/mockExam";
import { rubricParts } from "../../lib/practice";
import { PartCard } from "../practice/PartCard";
import { ExamPartStimuliToggle } from "./ExamPartStimuliToggle";
import { ExamStimuliBlock } from "./ExamStimuliBlock";

interface ExamPartRowProps {
  question: MockExamQuestion;
  part: PracticePart;
  /** Whether the question's parts stand beside their own data, not beside one shared column. */
  sideBySide: boolean;
  /** The question's drafts by part id. */
  drafts: Record<string, ExamPartDraft>;
  problems: readonly GradingProblem[];
  onDraft: (partId: string, change: Partial<ExamPartDraft>) => void;
  onAnswerBlur: () => void;
}

/**
 * The part beside the data it names (above it on phones). A part that names none offers the
 * question's data behind a toggle.
 *
 * @param props The question, the part, its drafts and the handlers.
 * @returns The part.
 */
export function ExamPartRow(props: ExamPartRowProps) {
  const { question, part, sideBySide, drafts, onDraft } = props;
  const { t } = useTranslation();
  const paperLeaves = rubricParts([part]);
  const named = sideBySide ? namedStimuli(question, part) : [];
  const body = (
    <div className="kh-exam-part-wrap" data-open-data={sideBySide || undefined}>
      <PartCard
        part={part}
        drafts={drafts}
        results={null}
        problems={props.problems}
        disabled={false}
        ticksLocked
        rubricNote={t("exams.mock.runner.rubricNote")}
        onDraft={onDraft}
        onAnswerBlur={props.onAnswerBlur}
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
              onChange={(event) => onDraft(leaf.id, { paperDone: event.currentTarget.checked })}
              label={
                paperLeaves.length > 1
                  ? t("exams.mock.runner.solvedOnPaperPart", { label: leaf.label })
                  : t("exams.mock.runner.solvedOnPaper")
              }
            />
          ))}
        </div>
      )}
      {named.length === 0 && <ExamPartStimuliToggle stimuli={partStimuliFor(question, part)} />}
    </div>
  );
  if (named.length === 0) return body;
  return (
    <div className="kh-exam-part-row">
      <div className="kh-exam-part-data">
        <ExamStimuliBlock question={question} only={named} />
      </div>
      {body}
    </div>
  );
}
