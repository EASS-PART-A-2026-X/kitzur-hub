/**
 * One generated mock exam in the course's list: its facts, attempt history and actions.
 */
import { Button, Group, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { EXAM_ATTEMPT_STATUS } from "../../api/generated";
import type { MockExamSummary } from "../../api/types";
import { ROUTES } from "../../config/constants";
import { EXAM_ROUTES } from "../../config/exams";
import { useMockExamAttempts } from "../../hooks/useMockExams";
import { formatInstantDate } from "../../lib/dates";
import { formatPoints } from "../../lib/format";
import { dirOf } from "../../lib/text";
import { RowActionsMenu } from "../RowActionsMenu";
import { ExamTimeLeft } from "./ExamTimeLeft";

interface MockExamCardProps {
  exam: MockExamSummary;
  onDelete: () => void;
}

/**
 * Title, date, duration, question count and cap, a partial-exam badge, the best final score, a
 * note while the last attempt still waits for self-grading, and
 * "start" (opens the cover page), "resume" (opens the active attempt, with the time it has left)
 * or "latest result". Delete sits in the overflow menu, away from the main action.
 *
 * @param props The exam and its delete handler.
 * @returns The card.
 */
export function MockExamCard({ exam, onDelete }: MockExamCardProps) {
  const { t } = useTranslation();
  const resume = exam.active_attempt_id;
  const attempts = useMockExamAttempts(
    exam.id,
    exam.best_capped_points !== null || resume !== null,
  );
  const running = attempts.data?.find((attempt) => attempt.id === resume);
  const submitted =
    attempts.data?.filter((attempt) => attempt.status === EXAM_ATTEMPT_STATUS.SUBMITTED) ?? [];
  const latestSubmitted = submitted[0];
  // A score with rubric parts still to mark is not final, so it never counts as the best one.
  const finalScores = submitted.flatMap((attempt) =>
    attempt.fully_graded && attempt.capped_points !== null ? [attempt.capped_points] : [],
  );
  return (
    <article className="kh-mock-card" aria-label={exam.title}>
      <div className="kh-mock-card-head">
        <Text fw={600} size="lg" dir={dirOf(exam.title)}>
          {exam.title}
        </Text>
        {exam.warning_count > 0 && (
          <span className="kh-tag">{t("exams.mock.partial", { count: exam.warning_count })}</span>
        )}
        <RowActionsMenu
          label={t("exams.mock.actions", { title: exam.title })}
          className="kh-mock-card-menu"
          onDelete={onDelete}
        />
      </div>
      <p className="kh-facts kh-muted">
        <span>
          {t("exams.mock.facts.created", {
            date: formatInstantDate(exam.created_at),
          })}
        </span>
        <span>{t("exams.facts.duration", { minutes: exam.duration_minutes })}</span>
        <span>{t("exams.facts.questions", { count: exam.question_count })}</span>
        <span>{t("exams.mock.facts.cap", { points: formatPoints(exam.cap_points) })}</span>
      </p>
      {exam.attempt_count > 0 && (
        <p className="kh-facts">
          <span>{t("exams.mock.attempts", { count: exam.attempt_count })}</span>
          {finalScores.length > 0 && (
            <span className="kh-figures">
              {t("exams.mock.best", { points: formatPoints(Math.max(...finalScores)) })}
            </span>
          )}
          {latestSubmitted?.fully_graded === false && (
            <span>{t("exams.mock.awaitingGrading")}</span>
          )}
        </p>
      )}
      <Group gap="md">
        {resume !== null ? (
          <Button
            component={Link}
            to={ROUTES.mockExamAttempt(exam.course_id, exam.id, resume)}
            variant="filled"
          >
            {t("exams.mock.resume")}
          </Button>
        ) : (
          <Button
            component={Link}
            to={EXAM_ROUTES.mockExamCover(exam.course_id, exam.id)}
            variant="filled"
          >
            {t("exams.mock.start")}
          </Button>
        )}
        {running && (
          <ExamTimeLeft startedAt={running.started_at} durationMinutes={exam.duration_minutes} />
        )}
        {latestSubmitted && (
          <Link
            className="kh-text-action"
            to={ROUTES.mockExamAttempt(exam.course_id, exam.id, latestSubmitted.id)}
          >
            {t("exams.mock.lastResult")}
          </Link>
        )}
      </Group>
    </article>
  );
}
