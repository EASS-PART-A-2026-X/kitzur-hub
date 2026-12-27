/**
 * One flagged lecture moment: its lecture, kind of hint, topic, reason, the quoted words
 * and a link that opens the lecture at that moment.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { CourseRadarHit } from "../../api/types";
import { ROUTES } from "../../config/constants";
import { isAskedInClass } from "../../lib/examHint";
import { dirOf } from "../../lib/text";
import { RadarHintTag } from "../RadarHintTag";
import { SpeakerQuote } from "../SpeakerQuote";

/**
 * Render the hit as a list item.
 *
 * @param props The course and the hit.
 * @returns The row.
 */
export function RadarHitRow({ courseId, hit }: { courseId: number; hit: CourseRadarHit }) {
  const { t } = useTranslation();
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
        <RadarHintTag kind={hit.signal_kind} speaker={hit.speaker} />
      </div>
      <Text fw={500} dir={dirOf(hit.topic)}>
        {hit.topic}
      </Text>
      <SpeakerQuote speaker={hit.speaker}>{hit.quote}</SpeakerQuote>
      {!isAskedInClass(hit.speaker) && (
        <Text size="sm" className="kh-muted" dir={dirOf(hit.reason)}>
          {hit.reason}
        </Text>
      )}
    </li>
  );
}
