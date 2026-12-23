/**
 * Actionable study-next list on exam results: up to three biggest topic gaps by lost points,
 * each paired with its lecture moment (when grounded) and a practice link.
 */
import { Text, Title } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { MockExamAttemptDetail } from "../../api/types";
import { ROUTES } from "../../config/constants";
import { studyNextGaps } from "../../lib/examResults";
import { formatPoints } from "../../lib/format";
import { dirOf } from "../../lib/text";
import { PartRewatch } from "../practice/PartRewatch";

interface ExamStudyNextProps {
  attempt: MockExamAttemptDetail;
  courseId: number;
}

/**
 * List the top weak topics with lost points, lecture moment and practice link.
 *
 * @param props The submitted attempt and its course id.
 * @returns The study-next section, or nothing when no points were lost.
 */
export function ExamStudyNext({ attempt, courseId }: ExamStudyNextProps) {
  const { t } = useTranslation();
  const gaps = studyNextGaps(attempt);
  if (gaps.length === 0) return null;

  return (
    <section className="kh-study-next" aria-label={t("exams.mock.results.studyNextTitle")}>
      <Title order={2} size="h4">
        {t("exams.mock.results.studyNextTitle")}
      </Title>
      <ul className="kh-study-next-list">
        {gaps.map((gap) => {
          const practiceTo =
            gap.grounding?.lecture_id != null
              ? ROUTES.practiceLecture(courseId, gap.grounding.lecture_id)
              : ROUTES.section(courseId, "practice");
          return (
            <li key={gap.topic} className="kh-study-next-item">
              <div className="kh-study-next-head">
                <Text fw={600} dir={dirOf(gap.topic)}>
                  {gap.topic}
                </Text>
                <span className="kh-figures kh-muted">
                  {t("exams.mock.results.studyNextLost", {
                    points: formatPoints(gap.lostPoints),
                  })}
                </span>
              </div>
              <PartRewatch courseId={courseId} grounding={gap.grounding} />
              <div className="kh-study-next-actions">
                <Link className="kh-text-action" to={practiceTo}>
                  {t("exams.mock.results.studyNextPractice")}
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
