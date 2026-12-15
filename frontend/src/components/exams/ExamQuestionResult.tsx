/**
 * One graded exam question: the student's answers with every revealed key, rubric ticks that
 * regrade at once, rewatch links and "save to practice" per top-level part.
 */
import { Text } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ANSWER_TYPE } from "../../api/generated";
import type { MockExamAttemptDetail, MockExamQuestion, PartResult } from "../../api/types";
import { useGradeMockExamRubric, useSaveExamPartToPractice } from "../../hooks/useMockExamAttempt";
import { useNotify } from "../../hooks/useNotify";
import { formatPoints } from "../../lib/format";
import { EMPTY_DRAFT, type PartDraft } from "../../lib/practice";
import { dirOf } from "../../lib/text";
import { PartCard } from "../practice/PartCard";
import { StimulusView } from "../practice/StimulusView";
import { ExamPartActions } from "./ExamPartActions";

interface ExamQuestionResultProps {
  attempt: MockExamAttemptDetail;
  question: MockExamQuestion;
  courseId: number;
}

/**
 * Rebuild the drafts the student sent, plus the rubric ticks saved so far.
 *
 * @param attempt The submitted attempt.
 * @param questionId The question.
 * @param results The question's part results by part id.
 * @returns Drafts by part id.
 */
function sentDrafts(
  attempt: MockExamAttemptDetail,
  questionId: number,
  results: Record<string, PartResult>,
): Record<string, PartDraft> {
  const drafts: Record<string, PartDraft> = {};
  for (const answer of attempt.answers[questionId] ?? []) {
    const draft = { ...EMPTY_DRAFT };
    if (answer.answer_type === ANSWER_TYPE.CHOICE) draft.chosen = answer.chosen_index;
    else if (answer.answer_type === ANSWER_TYPE.FINAL) draft.value = answer.value;
    drafts[answer.part_id] = draft;
  }
  for (const result of Object.values(results)) {
    if (result.answer_type !== ANSWER_TYPE.RUBRIC) continue;
    drafts[result.part_id] = { ...EMPTY_DRAFT, ticked: result.ticked ?? [] };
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
  const grade = useGradeMockExamRubric(attempt.id, courseId);
  const save = useSaveExamPartToPractice(courseId);
  const graded = attempt.question_results.find((q) => q.question_id === question.id);
  const results = Object.fromEntries(
    (graded?.part_results ?? []).map((part) => [part.part_id, part]),
  );
  const [drafts, setDrafts] = useState(() => sentDrafts(attempt, question.id, results));
  const [saved, setSaved] = useState<string[]>([]);

  /**
   * Keep a rubric tick and save it; on failure, go back to the saved ticks.
   *
   * @param partId The rubric part.
   * @param change The new ticks (other changes cannot happen after submitting).
   */
  const tick = (partId: string, change: Partial<PartDraft>) => {
    const ticked = change.ticked;
    if (!ticked) return;
    const before = drafts[partId] ?? EMPTY_DRAFT;
    setDrafts((all) => ({ ...all, [partId]: { ...before, ticked } }));
    grade.mutate(
      {
        question_id: question.id,
        rubric: [{ answer_type: ANSWER_TYPE.RUBRIC, part_id: partId, ticked }],
      },
      {
        onError: (error) => {
          setDrafts((all) => ({ ...all, [partId]: before }));
          notify.error(error);
        },
      },
    );
  };

  return (
    <section
      className="kh-exam-question"
      aria-label={t("exams.mock.results.question", { n: question.position })}
    >
      <header className="kh-exam-question-head">
        <Text fw={600}>{t("exams.mock.results.question", { n: question.position })}</Text>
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
        {question.prompt}
      </Text>
      {question.shared_stimuli.length + question.stimuli.length > 0 && (
        <div className="kh-stimuli">
          {[...question.shared_stimuli, ...question.stimuli].map((stimulus) => (
            <StimulusView key={stimulus.id} stimulus={stimulus} />
          ))}
        </div>
      )}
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
