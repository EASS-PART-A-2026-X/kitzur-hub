/**
 * The score of a submitted attempt, large, with the facts around it.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { MockExamAttemptDetail } from "../../api/types";
import { formatClock, formatPoints } from "../../lib/format";
import { secondsBetween, ungradedRubricCount } from "../../lib/mockExam";

/**
 * The capped score out of the maximum, the raw points when they passed the cap, the time it
 * took, and how many rubric parts still wait for ticks.
 *
 * @param props The submitted attempt.
 * @returns The hero block.
 */
export function ExamScoreHero({ attempt }: { attempt: MockExamAttemptDetail }) {
  const { t } = useTranslation();
  const capped = attempt.capped_points ?? 0;
  const earned = attempt.earned_points ?? 0;
  const ungraded = ungradedRubricCount(attempt.question_results);
  return (
    <section className="kh-score-hero" aria-label={t("exams.mock.results.score")}>
      <Text size="sm" className="kh-muted">
        {t("exams.mock.results.score")}
      </Text>
      <p className="kh-score-line" data-testid="exam-score">
        <span className="kh-score-number kh-figures">{formatPoints(capped)}</span>
        <span className="kh-muted kh-figures">
          {t("exams.mock.results.scoreOf", { max: formatPoints(attempt.max_points) })}
        </span>
      </p>
      {earned > attempt.max_points && (
        <Text size="sm" className="kh-figures">
          {t("exams.mock.results.raw", { earned: formatPoints(earned) })}
        </Text>
      )}
      <p className="kh-facts kh-muted">
        {attempt.submitted_at && (
          <span className="kh-figures">
            {t("exams.mock.results.elapsed", {
              time: formatClock(secondsBetween(attempt.started_at, attempt.submitted_at)),
            })}
          </span>
        )}
        {ungraded > 0 && (
          <span className="kh-on-exam">
            {t("exams.mock.results.ungraded", { count: ungraded })}
          </span>
        )}
      </p>
    </section>
  );
}
