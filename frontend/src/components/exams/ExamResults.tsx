/**
 * A submitted mock exam: interim or final score, "what to study next" gaps, topic breakdown,
 * and collapsible question results (open for questions needing self-grading, collapsed when done).
 */
import { Stack, Title } from "@mantine/core";
import { type Ref, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { MockExamAttemptDetail } from "../../api/types";
import { ROUTES } from "../../config/constants";
import { clearExamDraft } from "../../lib/examDraft";
import { questionNeedsGrading } from "../../lib/examOpenPoints";
import { dirOf } from "../../lib/text";
import { ExamQuestionResult } from "./ExamQuestionResult";
import { ExamScoreHero } from "./ExamScoreHero";
import { ExamSkipUnsolved } from "./ExamSkipUnsolved";
import { ExamStudyNext } from "./ExamStudyNext";
import { ExamTopicBreakdown } from "./ExamTopicBreakdown";

interface ExamResultsProps {
  attempt: MockExamAttemptDetail;
  courseId: number;
  /** The title, focused when the exam was just submitted. */
  titleRef?: Ref<HTMLHeadingElement>;
}

/**
 * The questions whose points self-grading can still change.
 *
 * @param attempt The submitted attempt.
 * @returns Their ids.
 */
function waitingQuestions(attempt: MockExamAttemptDetail): Set<number> {
  const waiting = attempt.exam.questions.filter((question) =>
    questionNeedsGrading(
      question,
      attempt.question_results.find((item) => item.question_id === question.id),
    ),
  );
  return new Set(waiting.map((question) => question.id));
}

/**
 * The results page body. Questions needing self-grading start open and finished ones start
 * collapsed; rubric ticks regrade on the server so the score and study-next gaps update live.
 *
 * @param props The submitted attempt and its course.
 * @returns The results.
 */
export function ExamResults({ attempt, courseId, titleRef }: ExamResultsProps) {
  const { t } = useTranslation();
  const { exam } = attempt;
  const waiting = waitingQuestions(attempt);
  const [openIds, setOpenIds] = useState(waiting);

  // Drop any leftover draft from another tab once the submitted attempt renders.
  useEffect(() => clearExamDraft(attempt.id), [attempt.id]);

  /** Toggle one question's expanded state. */
  const toggleQuestion = (questionId: number) =>
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });

  /** Collapse one question after the student finishes grading it. */
  const collapseQuestion = (questionId: number) =>
    setOpenIds((current) => {
      if (!current.has(questionId)) return current;
      const next = new Set(current);
      next.delete(questionId);
      return next;
    });

  return (
    <Stack gap="lg">
      <Link className="kh-text-action kh-self-start" to={ROUTES.section(courseId, "exams")}>
        {t("exams.mock.results.back")}
      </Link>
      <Title ref={titleRef} tabIndex={-1} order={1} size="h2" dir={dirOf(exam.title)}>
        {exam.title}
      </Title>
      <ExamScoreHero attempt={attempt} />
      <ExamSkipUnsolved
        attempt={attempt}
        courseId={courseId}
        onDone={(graded) => setOpenIds(waitingQuestions(graded))}
      />
      <ExamStudyNext attempt={attempt} courseId={courseId} />
      <ExamTopicBreakdown attempt={attempt} />
      {exam.questions.map((question) => (
        <ExamQuestionResult
          key={question.id}
          attempt={attempt}
          question={question}
          courseId={courseId}
          expanded={openIds.has(question.id)}
          needsGrading={waiting.has(question.id)}
          onToggle={() => toggleQuestion(question.id)}
          onFinishGrading={() => collapseQuestion(question.id)}
        />
      ))}
    </Stack>
  );
}
