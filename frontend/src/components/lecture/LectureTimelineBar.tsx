/**
 * Thin horizontal lecture timeline above the tabs: topic spans from summary start times and gold
 * marks at exam-hint timestamps, running left to right with real start and end times.
 */
import { UnstyledButton } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { LectureAnalysis, RadarHit, Segment } from "../../api/types";
import {
  DESKTOP_MARK_GAP_PCT,
  TIMELINE_TOUCH_QUERY,
  TOUCH_MARK_GAP_PCT,
} from "../../config/lectureTimeline";
import { formatClock } from "../../lib/format";
import { buildLectureTimeline, type TimelineTopic } from "../../lib/lectureTimeline";
import { TimelineMark } from "./TimelineMark";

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
 * Interactive timeline bar of a lecture's topics and exam hints. Renders nothing when the lecture
 * has no saved analysis or no real timestamps.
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
      <div className="kh-lbar-track" dir="ltr">
        <span className="kh-lbar-rail" aria-hidden />
        {timeline.topics.map((topic, index) => {
          const time = formatClock(topic.startSec);
          const isLast = index === timeline.topics.length - 1;
          return (
            <UnstyledButton
              key={topic.sectionNumber}
              type="button"
              className="kh-lbar-topic"
              data-last={isLast || undefined}
              ms={`${topic.startPct}%`}
              w={`${topic.widthPct}%`}
              aria-label={t("lectureAnalysis.timeline.topicLabel", { title: topic.title, time })}
              title={`${time} · ${topic.title}`}
              onClick={() => onSelectTopic(topic)}
            >
              <span className="kh-lbar-topic-fill" aria-hidden />
            </UnstyledButton>
          );
        })}
        {timeline.marks.map((group) => (
          <TimelineMark key={group.id} group={group} onSelectHit={onSelectHit} />
        ))}
      </div>
      <div className="kh-lbar-ends" dir="ltr">
        <span className="kh-ts">{formatClock(0)}</span>
        <span className="kh-ts">{formatClock(timeline.endSec)}</span>
      </div>
    </section>
  );
}
