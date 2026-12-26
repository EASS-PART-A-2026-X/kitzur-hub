/**
 * One flagged lecture moment: its lecture, kind of hint, topic, reason, the quoted words
 * and a link that opens the lecture at that moment.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { RADAR_SIGNAL_KIND } from "../../api/generated";
import type { CourseRadarHit } from "../../api/types";
import { ROUTES } from "../../config/constants";
import { dirOf } from "../../lib/text";

/**
 * Render the hit as a list item.
 *
 * @param props The course and the hit.
 * @returns The row.
 */
export function RadarHitRow({ courseId, hit }: { courseId: number; hit: CourseRadarHit }) {
  const { t } = useTranslation();
  // Only a stated "this will be on the exam" earns the accent; other kinds stay neutral.
  const tag =
    hit.signal_kind === RADAR_SIGNAL_KIND.EXPLICIT_EXAM ? "kh-tag kh-tag-accent" : "kh-tag";
  return (
    <li className="kh-radar-hit">
      <div className="kh-radar-hit-head">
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
        <Text size="sm" className="kh-muted" dir={dirOf(hit.lecture_title)}>
          {hit.lecture_title}
        </Text>
        <span className={tag}>{t(`exams.radar.signals.${hit.signal_kind}`)}</span>
      </div>
      <Text fw={500} dir={dirOf(hit.topic)}>
        {hit.topic}
      </Text>
      {/* The hit does not say who spoke, so the quote keeps the neutral voice. */}
      <Text className="kh-quote kh-quote-other" dir={dirOf(hit.quote)}>
        {hit.quote}
      </Text>
      <Text size="sm" className="kh-muted" dir={dirOf(hit.reason)}>
        {hit.reason}
      </Text>
    </li>
  );
}
