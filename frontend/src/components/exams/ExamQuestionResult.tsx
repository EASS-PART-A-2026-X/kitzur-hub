/**
 * One graded exam question: collapsible summary when finished, open when rubric parts need
 * grading, live rubric ticks, and one clear action row per open question.
 */
import { Text } from "@mantine/core";
import { useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ANSWER_TYPE } from "../../api/generated";
import type { MockExamAttemptDetail, MockExamQuestion } from "../../api/types";
import {
  useGradeMockExamRubric,
  useSaveExamQuestionToPractice,
} from "../../hooks/useMockExamAttempt";
import { useNotify } from "../../hooks/useNotify";
import {
  mergedDrafts,
  type PendingTick,
  partStimuliFor,
  submittedDrafts,
  ungradedRubricAnswers,
} from "../../lib/examResults";
import type { PartDraft } from "../../lib/practice";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { PartCard } from "../practice/PartCard";
import { ExamPartActions } from "./ExamPartActions";
import { ExamPartStimuliToggle } from "./ExamPartStimuliToggle";
import { ExamQuestionResultActions } from "./ExamQuestionResultActions";
import { ExamQuestionResultHead } from "./ExamQuestionResultHead";
import { ExamStimuliBlock } from "./ExamStimuliBlock";

interface ExamQuestionResultProps {
  attempt: MockExamAttemptDetail;
  question: MockExamQuestion;
  courseId: number;
  expanded: boolean;
  needsGrading: boolean;
  onToggle: () => void;
  onFinishGrading: () => void;
}

/**
 * Collapsible question result card. Rubric ticks patch immediately so the score updates live,
 * and one clear action per open question finishes grading or saves the question to practice.
 *
 * @param props The attempt, question, course, collapse state and handlers.
 * @returns The question result section.
 */
export function ExamQuestionResult({
  attempt,
  question,
  courseId,
  expanded,
  needsGrading,
  onToggle,
  onFinishGrading,
}: ExamQuestionResultProps) {
  const { t } = useTranslation();
  const notify = useNotify();
  const bodyId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const grade = useGradeMockExamRubric(attempt.id, attempt.mock_exam_id, courseId);
  const practice = useSaveExamQuestionToPractice(courseId, attempt.mock_exam_id, question);
  const graded = attempt.question_results.find((q) => q.question_id === question.id);
  const results = useMemo(
    () => Object.fromEntries((graded?.part_results ?? []).map((part) => [part.part_id, part])),
    [graded],
  );
  const baseDrafts = useMemo(
    () => submittedDrafts(attempt.answers[question.id]),
    [attempt.answers, question.id],
  );
  const [pending, setPending] = useState<PendingTick | null>(null);
  const drafts = useMemo(
    () => mergedDrafts(baseDrafts, results, pending),
    [baseDrafts, results, pending],
  );

  /** Optimistically toggle a rubric item and save it immediately. */
  const tick = (partId: string, change: Partial<PartDraft>) => {
    const ticked = change.ticked;
    if (!ticked) return;
    setPending({ partId, ticked });
    grade.mutate(
      {
        question_id: question.id,
        rubric: [{ answer_type: ANSWER_TYPE.RUBRIC, part_id: partId, ticked }],
      },
      { onError: notify.error, onSettled: () => setPending(null) },
    );
  };

  /** Collapse the question, and move focus off the finish button that goes with it. */
  const closeGraded = () => {
    onFinishGrading();
    toggleRef.current?.focus();
  };

  /** Mark any remaining ungraded rubric parts of this question as graded (even with 0 ticks). */
  const finishGrading = () => {
    const rubric = ungradedRubricAnswers(graded, drafts);
    if (rubric.length === 0) {
      closeGraded();
      return;
    }
    grade.mutate(
      { question_id: question.id, rubric },
      { onSuccess: closeGraded, onError: notify.error },
    );
  };

  const hasStimuli = question.shared_stimuli.length > 0 || question.stimuli.length > 0;
  return (
    <section
      className="kh-exam-question"
      data-expanded={expanded || undefined}
      aria-label={t("exams.mock.runner.question", { n: question.position })}
    >
      <ExamQuestionResultHead
        question={question}
        graded={graded}
        expanded={expanded}
        needsGrading={needsGrading}
        bodyId={bodyId}
        toggleRef={toggleRef}
        onToggle={onToggle}
      />
      {expanded && (
        <div id={bodyId} className="kh-result-question-body">
          <Text fw={500} className="kh-pre-wrap" dir={dirOf(question.prompt)}>
            <FormulaText>{question.prompt}</FormulaText>
          </Text>
          {hasStimuli && <ExamStimuliBlock question={question} />}
          {question.parts.map((part) => (
            <div key={part.id} className="kh-result-part">
              <PartCard
                part={part}
                drafts={drafts}
                results={results}
                problem={null}
                disabled
                ticksLocked={grade.isPending}
                onDraft={tick}
              />
              <ExamPartStimuliToggle stimuli={partStimuliFor(question, part)} />
              <ExamPartActions courseId={courseId} part={part} />
            </div>
          ))}
          <ExamQuestionResultActions
            courseId={courseId}
            needsGrading={needsGrading}
            grading={grade.isPending}
            saving={practice.saving}
            saved={practice.saved}
            onFinishGrading={finishGrading}
            onSaveQuestion={practice.save}
          />
        </div>
      )}
    </section>
  );
}
