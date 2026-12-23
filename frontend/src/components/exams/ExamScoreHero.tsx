/**
 * The score of a submitted attempt: interim progress while rubric parts still wait for
 * self-grading, and the final capped score once every part is graded.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { MockExamAttemptDetail } from "../../api/types";
import { ungradedSummary } from "../../lib/examResults";
import { formatClock, formatPoints } from "../../lib/format";
import { secondsBetween } from "../../lib/mockExam";

/**
 * While ungraded rubric parts remain, show points earned so far, how many parts wait and how
 * many points stay open, never a final-looking "X of 100" score. Once graded, show the final
 * capped score and raw total if above the cap.
 *
 * @param props The submitted attempt.
 * @returns The hero block.
 */
export function ExamScoreHero({ attempt }: { attempt: MockExamAttemptDetail }) {
  const { t } = useTranslation();
  const capped = attempt.capped_points ?? 0;
  const earned = attempt.earned_points ?? 0;
  const ungraded = ungradedSummary(attempt.question_results);
  const partial = ungraded.count > 0;
  const label = partial ? t("exams.mock.results.scoreSoFarTitle") : t("exams.mock.results.score");

  return (
    <section className="kh-score-hero" aria-label={label}>
      <Text size="sm" className="kh-muted">
        {label}
      </Text>
      {partial ? (
        <p className="kh-score-line" data-testid="exam-score">
          <span className="kh-score-number kh-figures">{formatPoints(earned)}</span>
          <span className="kh-muted">{t("exams.mock.results.pointsSoFar")}</span>
        </p>
      ) : (
        <>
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
        </>
      )}
      <p className="kh-facts kh-muted">
        {partial && (
          <>
            <span className="kh-on-exam">
              {t("exams.mock.results.ungraded", { count: ungraded.count })}
            </span>
            <span className="kh-figures">
              {t("exams.mock.results.openPoints", { points: formatPoints(ungraded.openPoints) })}
            </span>
          </>
        )}
        {attempt.submitted_at && (
          <span className="kh-figures">
            {t("exams.mock.results.elapsed", {
              time: formatClock(secondsBetween(attempt.started_at, attempt.submitted_at)),
            })}
          </span>
        )}
      </p>
    </section>
  );
}
