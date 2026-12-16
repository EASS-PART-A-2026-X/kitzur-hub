/**
 * A lecture's exam radar: the moments the lecture hinted at the exam.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { RADAR_SIGNAL_KIND } from "../../api/generated";
import type { RadarHit } from "../../api/types";
import { dirOf } from "../../lib/text";
import { TimestampJump } from "./TimestampJump";

interface LectureRadarListProps {
  hits: RadarHit[];
  /** Open the transcript at a block. */
  onJump: (segmentIndex: number) => void;
}

/**
 * "This will be on the exam": each hit's kind of hint, topic, why it counts, the verbatim words
 * and where they were said. An explicit exam mention carries the one accent.
 *
 * @param props The lecture's radar hits and the jump handler.
 * @returns The radar section.
 */
export function LectureRadarList({ hits, onJump }: LectureRadarListProps) {
  const { t } = useTranslation();
  return (
    <section className="kh-la-block" aria-label={t("lectureAnalysis.radar")}>
      <h2 className="kh-la-heading">{t("lectureAnalysis.radar")}</h2>
      {hits.length === 0 ? (
        <Text className="kh-muted">{t("lectureAnalysis.radarEmpty")}</Text>
      ) : (
        <ol className="kh-la-list">
          {hits.map((hit) => (
            <li key={hit.id} className="kh-la-item">
              <div className="kh-la-item-head">
                <span
                  className={
                    hit.signal_kind === RADAR_SIGNAL_KIND.EXPLICIT_EXAM
                      ? "kh-tag kh-tag-accent"
                      : "kh-tag"
                  }
                >
                  {t(`lectureAnalysis.signals.${hit.signal_kind}`)}
                </span>
                <TimestampJump seconds={hit.start_sec} onJump={() => onJump(hit.segment_index)} />
              </div>
              <h4 className="kh-la-item-title" dir={dirOf(hit.topic)}>
                {hit.topic}
              </h4>
              <Text size="sm" className="kh-muted" dir={dirOf(hit.reason)}>
                {hit.reason}
              </Text>
              <blockquote className="kh-quote kh-la-quote" dir={dirOf(hit.quote)}>
                {hit.quote}
              </blockquote>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
