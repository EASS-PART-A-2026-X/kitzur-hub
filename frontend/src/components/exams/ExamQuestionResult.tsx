/**
 * One graded exam question: the student's answers with every revealed key, rubric ticks that
 * regrade at once, rewatch links and "save to practice" per top-level part.
 */
import { Text } from "@mantine/core";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ANSWER_TYPE } from "../../api/generated";
import type { MockExamAttemptDetail, MockExamQuestion, PartResult } from "../../api/types";
import { useGradeMockExamRubric, useSaveExamPartToPractice } from "../../hooks/useMockExamAttempt";
import { useNotify } from "../../hooks/useNotify";
import { formatPoints } from "../../lib/format";
import { EMPTY_DRAFT, type PartDraft } from "../../lib/practice";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { PartCard } from "../practice/PartCard";
import { ExamPartActions } from "./ExamPartActions";
import { ExamStimuliBlock } from "./ExamStimuliBlock";

interface ExamQuestionResultProps {
  attempt: MockExamAttemptDetail;
  question: MockExamQuestion;
  courseId: number;
}

/** One optimistic rubric toggle waiting on the server's regraded attempt. */
interface PendingTick {
  partId: string;
  ticked: string[];
}

/**
 * Rebuild the immutable choice and final drafts the student submitted for one question.
 *
 * @param answers Submitted answers for the question.
 * @returns Drafts by part id.
 */
function submittedDrafts(
  answers: MockExamAttemptDetail["answers"][number] | undefined,
): Record<string, PartDraft> {
  const drafts: Record<string, PartDraft> = {};
  for (const answer of answers ?? []) {
    const draft = { ...EMPTY_DRAFT };
    if (answer.answer_type === ANSWER_TYPE.CHOICE) draft.chosen = answer.chosen_index;
    else if (answer.answer_type === ANSWER_TYPE.FINAL) draft.value = answer.value;
    drafts[answer.part_id] = draft;
  }
  return drafts;
}

/**
 * Merge server rubric ticks (and any in-flight optimistic toggle) onto the submitted drafts.
 *
 * @param base Immutable choice and final drafts.
 * @param results Graded part results by part id.
 * @param pending In-flight rubric toggle, if any.
 * @returns Complete drafts by part id.
 */
function mergedDrafts(
  base: Record<string, PartDraft>,
  results: Record<string, PartResult>,
  pending: PendingTick | null,
): Record<string, PartDraft> {
  const drafts: Record<string, PartDraft> = { ...base };
  for (const result of Object.values(results)) {
    if (result.answer_type !== ANSWER_TYPE.RUBRIC) continue;
    const ticked = pending?.partId === result.part_id ? pending.ticked : (result.ticked ?? []);
    drafts[result.part_id] = { ...EMPTY_DRAFT, ticked };
  }
  return drafts;
}

/**
 * The question card. A rubric tick is saved right away, so the score and topics above update.
 *
 * @param props The attempt, the question and the course.
 * @returns The card.
 */
export function ExamQuestionResult({ attempt, question, courseId }: ExamQuestionResultProps) {
  const { t } = useTranslation();
  const notify = useNotify();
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
  const [saved, setSaved] = useState<string[]>([]);
  const drafts = useMemo(
    () => mergedDrafts(baseDrafts, results, pending),
    [baseDrafts, results, pending],
  );

  /**
   * Optimistically show a rubric toggle and save it; clearing pending on settle reflects either
   * the regraded attempt or rolls back to the last server ticks on error.
   *
   * @param partId The rubric part.
   * @param change The new ticks (other changes cannot happen after submitting).
   */
  const tick = (partId: string, change: Partial<PartDraft>) => {
    const ticked = change.ticked;
    if (!ticked) return;
    setPending({ partId, ticked });
    grade.mutate(
      {
        question_id: question.id,
        rubric: [{ answer_type: ANSWER_TYPE.RUBRIC, part_id: partId, ticked }],
      },
      {
        onError: notify.error,
        onSettled: () => setPending(null),
      },
    );
  };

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
        {graded && (
          <span className="kh-figures">
            {t("exams.mock.results.questionScore", {
              earned: formatPoints(graded.earned_points),
              max: formatPoints(graded.max_points),
            })}
          </span>
        )}
      </header>
      <Text fw={500} className="kh-pre-wrap" dir={dirOf(question.prompt)}>
        <FormulaText>{question.prompt}</FormulaText>
      </Text>
      <ExamStimuliBlock question={question} />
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
          <ExamPartActions
            courseId={courseId}
            part={part}
            saved={saved.includes(part.id)}
            saving={save.isPending && save.variables?.partId === part.id}
            saveDisabled={save.isPending && save.variables?.partId !== part.id}
            onSave={() =>
              save.mutate(
                { examId: attempt.mock_exam_id, questionId: question.id, partId: part.id },
                {
                  onSuccess: () => setSaved((all) => [...all, part.id]),
                  onError: notify.error,
                },
              )
            }
          />
        </div>
      ))}
    </section>
  );
}
