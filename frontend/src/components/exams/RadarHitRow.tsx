/**
 * One flagged lecture moment of the course: the hint card with its lecture and a link that opens
 * the lecture at that moment.
 */
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { CourseRadarHit } from "../../api/types";
import { ROUTES } from "../../config/constants";
import { dirOf } from "../../lib/text";
import { HintCard } from "../HintCard";

/**
 * Render the hit as a list item.
 *
 * @param props The course and the hit.
 * @returns The card.
 */
export function RadarHitRow({ courseId, hit }: { courseId: number; hit: CourseRadarHit }) {
  const { t } = useTranslation();
  return (
    <HintCard hint={hit}>
      <Link
        className="kh-text-action kh-figures"
        dir="ltr"
        to={ROUTES.lectureSegment(courseId, hit.lecture_id, hit.segment_index)}
        aria-label={t("exams.radar.rewatchLabel", {
          lecture: hit.lecture_title,
          time: hit.timestamp,
        })}
      >
        {t("exams.radar.rewatch", { time: hit.timestamp })}
      </Link>
      <span className="kh-hint-lecture" dir={dirOf(hit.lecture_title)}>
        {hit.lecture_title}
      </span>
    </HintCard>
  );
}
