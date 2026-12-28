/**
 * Thin horizontal lecture timeline above the tabs: topic spans from summary start times and gold
 * marks at exam-hint timestamps, running left to right with real start and end times.
 */
import { useMediaQuery } from "@mantine/hooks";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { LectureAnalysis, RadarHit, Segment } from "../../api/types";
import {
  DESKTOP_MARK_GAP_PCT,
  TIMELINE_KEY_TONES,
  TIMELINE_TOPIC_TONE_COUNT,
  TIMELINE_TOUCH_QUERY,
  TOUCH_MARK_GAP_PCT,
} from "../../config/lectureTimeline";
import { formatClock } from "../../lib/format";
import { buildLectureTimeline, type TimelineTopic } from "../../lib/lectureTimeline";
import { TimelineMark } from "./TimelineMark";
import { TimelineTopicPiece } from "./TimelineTopicPiece";

interface LectureTimelineBarProps {
  /** Recorded lecture duration in seconds. */
  durationSec: number;
  /** Transcript segments for real start/end timestamps. */
  segments: readonly Segment[];
  /** Saved analysis, if loaded. */
  analysis: LectureAnalysis | undefined;
  /** Jump to a topic in the summary (or its snippet if the summary is absent). */
  onSelectTopic: (topic: TimelineTopic) => void;
  /** Open the transcript snippet for an exam hint. */
  onSelectHit: (hit: RadarHit) => void;
}

/**
 * Timeline bar of a lecture's topics and exam hints, with a key that says what each mark is and
 * does. On touch and phone screens a topic piece is too narrow for a finger, so only the exam hints
 * are buttons there; the summary's topic map is the way to a topic. Renders nothing when the
 * lecture has no saved analysis or no real timestamps.
 *
 * @param props Lecture duration, segments, analysis and jump handlers.
 * @returns The timeline section, or null.
 */
export function LectureTimelineBar({
  durationSec,
  segments,
  analysis,
  onSelectTopic,
  onSelectHit,
}: LectureTimelineBarProps) {
  const { t } = useTranslation();
  const touch = useMediaQuery(TIMELINE_TOUCH_QUERY);
  const minGapPct = touch ? TOUCH_MARK_GAP_PCT : DESKTOP_MARK_GAP_PCT;
  const timeline = useMemo(
    () => buildLectureTimeline(durationSec, segments, analysis, minGapPct),
    [durationSec, segments, analysis, minGapPct],
  );

  if (!timeline) return null;

  return (
    <section className="kh-lbar" aria-label={t("lectureAnalysis.timeline.label")}>
      <h2 className="kh-lbar-title">{t("lectureAnalysis.timeline.label")}</h2>
      <div className="kh-lbar-track" dir="ltr">
        <span className="kh-lbar-rail" aria-hidden />
        {timeline.topics.map((topic, index) => (
          <TimelineTopicPiece
            key={topic.sectionNumber}
            topic={topic}
            tone={index % TIMELINE_TOPIC_TONE_COUNT}
            last={index === timeline.topics.length - 1}
            onSelect={touch ? undefined : onSelectTopic}
          />
        ))}
        {timeline.marks.map((group) => (
          <TimelineMark key={group.id} group={group} onSelectHit={onSelectHit} />
        ))}
      </div>
      <div className="kh-lbar-ends" dir="ltr">
        <span className="kh-ts">{formatClock(0)}</span>
        <span className="kh-ts">{formatClock(timeline.endSec)}</span>
      </div>
      <ul className="kh-lbar-key">
        {timeline.topics.length > 0 && (
          <li>
            <span className="kh-lbar-key-topic" aria-hidden>
              {TIMELINE_KEY_TONES.slice(0, timeline.topics.length).map((tone) => (
                <span key={tone} className="kh-lbar-key-chip" data-tone={tone} />
              ))}
            </span>
            {t(
              touch
                ? "lectureAnalysis.timeline.topicKey"
                : "lectureAnalysis.timeline.topicKeyClickable",
            )}
          </li>
        )}
        {timeline.marks.length > 0 && (
          <li>
            <span className="kh-lbar-key-mark" aria-hidden />
            {t("lectureAnalysis.timeline.markKey")}
          </li>
        )}
      </ul>
    </section>
  );
}
