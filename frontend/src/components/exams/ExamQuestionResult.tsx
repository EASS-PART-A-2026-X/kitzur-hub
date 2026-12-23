/**
 * One graded exam question: collapsible summary when finished, open when rubric parts need
 * grading, live rubric ticks, and one clear action row per open question.
 */
import { Text, UnstyledButton } from "@mantine/core";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ANSWER_TYPE } from "../../api/generated";
import type { MockExamAttemptDetail, MockExamQuestion } from "../../api/types";
import { useGradeMockExamRubric, useSaveExamPartToPractice } from "../../hooks/useMockExamAttempt";
import { useNotify } from "../../hooks/useNotify";
import {
  mergedDrafts,
  type PendingTick,
  partStimuliFor,
  submittedDrafts,
  ungradedRubricAnswers,
} from "../../lib/examResults";
import { formatPoints } from "../../lib/format";
import type { PartDraft } from "../../lib/practice";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { PartCard } from "../practice/PartCard";
import { ExamPartActions } from "./ExamPartActions";
import { ExamPartStimuliToggle } from "./ExamPartStimuliToggle";
import { ExamQuestionResultActions } from "./ExamQuestionResultActions";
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
  const grade = useGradeMockExamRubric(attempt.id, attempt.mock_exam_id, courseId);
  const save = useSaveExamPartToPractice(courseId);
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
  const [savingAll, setSavingAll] = useState(false);
  const [savedAll, setSavedAll] = useState(false);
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

  /** Mark any remaining ungraded rubric parts of this question as graded (even with 0 ticks). */
  const finishGrading = () => {
    const rubric = ungradedRubricAnswers(graded, drafts);
    if (rubric.length === 0) {
      onFinishGrading();
      return;
    }
    grade.mutate(
      { question_id: question.id, rubric },
      { onSuccess: onFinishGrading, onError: notify.error },
    );
  };

  /** Save this question's top-level parts to the course's practice bank in one action. */
  const saveQuestion = async () => {
    if (savingAll || savedAll) return;
    setSavingAll(true);
    try {
      for (const part of question.parts) {
        await save.mutateAsync({
          examId: attempt.mock_exam_id,
          questionId: question.id,
          partId: part.id,
        });
      }
      setSavedAll(true);
    } catch (error) {
      notify.error(error);
    } finally {
      setSavingAll(false);
    }
  };

  const hasStimuli = question.shared_stimuli.length > 0 || question.stimuli.length > 0;
  return (
    <section
      className="kh-exam-question"
      data-expanded={expanded || undefined}
      aria-label={t("exams.mock.runner.question", { n: question.position })}
    >
      <header className="kh-result-question-head">
        <UnstyledButton
          type="button"
          className="kh-result-question-toggle"
          aria-expanded={expanded}
          aria-controls={bodyId}
          aria-label={t(
            expanded ? "exams.mock.results.collapseQuestion" : "exams.mock.results.expandQuestion",
            { n: question.position },
          )}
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
              {t("exams.mock.results.questionScore", {
                earned: formatPoints(graded.earned_points),
                max: formatPoints(graded.max_points),
              })}
            </span>
          )}
        </UnstyledButton>
      </header>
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
            saving={savingAll}
            saved={savedAll}
            onFinishGrading={finishGrading}
            onSaveQuestion={saveQuestion}
          />
        </div>
      )}
    </section>
  );
}
