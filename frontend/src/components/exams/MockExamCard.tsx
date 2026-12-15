/**
 * One generated mock exam in the course's list: its facts, attempt history and actions.
 */
import { Button, Group, Text, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { EXAM_ATTEMPT_STATUS } from "../../api/generated";
import type { MockExamSummary } from "../../api/types";
import { ROUTES } from "../../config/constants";
import { useMockExamAttempts } from "../../hooks/useMockExams";
import { formatInstantDate } from "../../lib/dates";
import { formatPoints } from "../../lib/format";
import { dirOf } from "../../lib/text";

interface MockExamCardProps {
  exam: MockExamSummary;
  /** An attempt of this exam is being started. */
  starting: boolean;
  /** Another exam is currently starting an attempt. */
  startDisabled: boolean;
  onStart: () => void;
  onDelete: () => void;
}

/**
 * Title, date, duration, question count and cap, a partial-exam badge, the best score, and
 * "start", "resume" or "latest result".
 *
 * @param props The exam and its handlers.
 * @returns The card.
 */
export function MockExamCard({
  exam,
  starting,
  startDisabled,
  onStart,
  onDelete,
}: MockExamCardProps) {
  const { t, i18n } = useTranslation();
  const attempts = useMockExamAttempts(exam.id, exam.best_capped_points !== null);
  const latestSubmitted = attempts.data?.find(
    (attempt) => attempt.status === EXAM_ATTEMPT_STATUS.SUBMITTED,
  );
  const resume = exam.active_attempt_id;
  return (
    <article className="kh-mock-card" aria-label={exam.title}>
      <div className="kh-mock-card-head">
        <Text fw={600} size="lg" dir={dirOf(exam.title)}>
          {exam.title}
        </Text>
        {exam.warning_count > 0 && (
          <span className="kh-tag">{t("exams.mock.partial", { count: exam.warning_count })}</span>
        )}
      </div>
      <p className="kh-facts kh-muted">
        <span>
          {t("exams.mock.facts.created", {
            date: formatInstantDate(exam.created_at, i18n.language),
          })}
        </span>
        <span>{t("exams.facts.duration", { minutes: exam.duration_minutes })}</span>
        <span>{t("exams.facts.questions", { count: exam.question_count })}</span>
        <span>{t("exams.mock.facts.cap", { points: formatPoints(exam.cap_points) })}</span>
      </p>
      {exam.attempt_count > 0 && (
        <p className="kh-facts">
          <span>{t("exams.mock.attempts", { count: exam.attempt_count })}</span>
          {exam.best_capped_points !== null && (
            <span className="kh-figures">
              {t("exams.mock.best", { points: formatPoints(exam.best_capped_points) })}
            </span>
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
          <Button variant="filled" loading={starting} disabled={startDisabled} onClick={onStart}>
            {t("exams.mock.start")}
          </Button>
        )}
        {latestSubmitted && (
          <Link
            className="kh-text-action"
            to={ROUTES.mockExamAttempt(exam.course_id, exam.id, latestSubmitted.id)}
          >
            {t("exams.mock.lastResult")}
          </Link>
        )}
        <UnstyledButton className="kh-text-action" onClick={onDelete}>
          {t("exams.mock.remove")}
        </UnstyledButton>
      </Group>
    </article>
  );
}
