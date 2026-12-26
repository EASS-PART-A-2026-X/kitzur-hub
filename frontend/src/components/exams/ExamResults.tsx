/**
 * A submitted mock exam: the score, the topics, and every question with its revealed keys.
 */
import { Stack, Title } from "@mantine/core";
import { type Ref, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { MockExamAttemptDetail } from "../../api/types";
import { ROUTES } from "../../config/constants";
import { clearExamDraft } from "../../lib/examDraft";
import { dirOf } from "../../lib/text";
import { ExamQuestionResult } from "./ExamQuestionResult";
import { ExamScoreHero } from "./ExamScoreHero";
import { ExamTopicBreakdown } from "./ExamTopicBreakdown";

interface ExamResultsProps {
  attempt: MockExamAttemptDetail;
  courseId: number;
  /** The title, focused when the exam was just submitted. */
  titleRef?: Ref<HTMLHeadingElement>;
}

/**
 * The results page body. Rubric ticks regrade on the server, and the returned attempt
 * replaces this one, so the score and topics follow every tick.
 *
 * @param props The submitted attempt and its course.
 * @returns The results.
 */
export function ExamResults({ attempt, courseId, titleRef }: ExamResultsProps) {
  const { t } = useTranslation();
  const { exam } = attempt;

  // Drop any leftover draft from another tab once the submitted attempt renders.
  useEffect(() => clearExamDraft(attempt.id), [attempt.id]);

  return (
    <Stack gap="lg">
      <Link className="kh-text-action" to={ROUTES.section(courseId, "exams")}>
        {t("exams.mock.results.back")}
      </Link>
      <Title ref={titleRef} tabIndex={-1} order={1} size="h2" dir={dirOf(exam.title)}>
        {exam.title}
      </Title>
      <ExamScoreHero attempt={attempt} />
      <ExamTopicBreakdown topics={attempt.topic_scores} />
      {exam.questions.map((question) => (
        <ExamQuestionResult
          key={question.id}
          attempt={attempt}
          question={question}
          courseId={courseId}
        />
      ))}
    </Stack>
  );
}
