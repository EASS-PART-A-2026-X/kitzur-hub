/**
 * A submitted mock exam: the score, the topics, and every question with its revealed keys.
 */
import { Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { MockExamAttemptDetail } from "../../api/types";
import { ROUTES } from "../../config/constants";
import { dirOf } from "../../lib/text";
import { ExamQuestionResult } from "./ExamQuestionResult";
import { ExamScoreHero } from "./ExamScoreHero";
import { ExamTopicBreakdown } from "./ExamTopicBreakdown";

interface ExamResultsProps {
  attempt: MockExamAttemptDetail;
  courseId: number;
}

/**
 * The results page body. Rubric ticks regrade on the server, and the returned attempt
 * replaces this one, so the score and topics follow every tick.
 *
 * @param props The submitted attempt and its course.
 * @returns The results.
 */
export function ExamResults({ attempt, courseId }: ExamResultsProps) {
  const { t } = useTranslation();
  const { exam } = attempt;
  return (
    <Stack gap="lg">
      <Link className="kh-text-action" to={ROUTES.section(courseId, "exams")}>
        {t("exams.mock.results.back")}
      </Link>
      <Text fw={600} size="xl" dir={dirOf(exam.title)}>
        {exam.title}
      </Text>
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
