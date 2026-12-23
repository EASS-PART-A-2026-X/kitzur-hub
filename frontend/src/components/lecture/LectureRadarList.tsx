/**
 * A lecture's exam radar: the moments the lecture hinted at the exam, with each quote shown
 * directly in the speaker's voice (serif for the lecturer only).
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { RADAR_SIGNAL_KIND, SPEAKER_ROLE } from "../../api/generated";
import type { RadarHit, Segment } from "../../api/types";
import { dirOf } from "../../lib/text";
import { SpeakerQuote } from "../SpeakerQuote";
import { TimestampJump } from "./TimestampJump";

interface LectureRadarListProps {
  hits: RadarHit[];
  /** Transcript blocks, used to look up who spoke each hint's quote. */
  segments: readonly Segment[];
  /** Show the transcript words at a block, highlighting a quote when given. */
  onJump: (segmentIndex: number, quote?: string | null) => void;
}

/**
 * "This will be on the exam": each hit shows its signal, topic, direct quote with speaker and
 * timestamp beneath, and why it matters. An explicit exam mention carries the one accent.
 *
 * @param props The lecture's radar hits, transcript segments and the jump handler.
 * @returns The radar section.
 */
export function LectureRadarList({ hits, segments, onJump }: LectureRadarListProps) {
  const { t } = useTranslation();
  return (
    <section className="kh-la-block kh-radar-block" aria-label={t("lectureAnalysis.radar")}>
      <h2 className="kh-la-heading">{t("lectureAnalysis.radar")}</h2>
      {hits.length === 0 ? (
        <Text className="kh-muted">{t("lectureAnalysis.radarEmpty")}</Text>
      ) : (
        <ol className="kh-la-list">
          {hits.map((hit) => {
            const speaker = segments[hit.segment_index]?.speaker ?? SPEAKER_ROLE.UNKNOWN;
            return (
              <li key={hit.id} className="kh-la-item kh-radar-item">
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
                  <h3 className="kh-la-item-title" dir={dirOf(hit.topic)}>
                    {hit.topic}
                  </h3>
                </div>
                {hit.quote !== "" && (
                  <SpeakerQuote speaker={speaker} className="kh-quote-featured kh-radar-quote">
                    {hit.quote}
                  </SpeakerQuote>
                )}
                <div className="kh-radar-meta">
                  <TimestampJump
                    seconds={hit.start_sec}
                    onJump={() => onJump(hit.segment_index, hit.quote)}
                  />
                </div>
                <Text size="sm" className="kh-muted" dir={dirOf(hit.reason)}>
                  {hit.reason}
                </Text>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
