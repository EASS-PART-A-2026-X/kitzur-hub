/**
 * Pure timeline geometry for the lecture bar: proportional topic segments from real summary
 * start times, and gold exam-hint marks grouped when neighbours would overlap.
 */
import type { LectureAnalysis, RadarHit, Segment } from "../api/types";
import { summarySectionId } from "../components/lecture/summary/sectionId";
import { PERCENT } from "../config/constants";
import { HALF, MIN_TOPIC_WIDTH_PCT, TRACK_END_PCT } from "../config/lectureTimeline";
import { hasAnalysis } from "./lectureAnalysis";
import { scrollToElement } from "./motion";

/** One topic span along the lecture timeline. */
export interface TimelineTopic {
  /** 1-based topic number matching the summary section anchor id. */
  sectionNumber: number;
  title: string;
  startSec: number;
  segmentIndex: number;
  startPct: number;
  widthPct: number;
}

/** One or more close exam hints combined into a single non-overlapping timeline button. */
export interface TimelineMarkGroup {
  /** Stable React key derived from the earliest hit in the group. */
  id: string;
  /** Hints in chronological order. */
  hits: RadarHit[];
  /** Real start time of the earliest hint in the group. */
  startSec: number;
  /** Clamped percentage along the track (0..100) where the mark button sits. */
  centerPct: number;
}

/** Built timeline data ready to render, or omitted when the lecture lacks analysis or times. */
interface LectureTimeline {
  endSec: number;
  topics: TimelineTopic[];
  marks: TimelineMarkGroup[];
}

/**
 * Clamp a number into an inclusive range.
 *
 * @param value Value to clamp.
 * @param min Lower bound.
 * @param max Upper bound.
 * @returns The clamped value.
 */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Group exam hints whose mark buttons would overlap on the track, clamping every button center
 * away from the edges so touch targets never overflow horizontally.
 *
 * Developer note: sorting ascending and comparing each next hit against the current cluster's
 * center guarantees that consecutive clusters stay at least `minGapPct` apart, because adding a
 * later hit can only move a cluster's center rightward (away from the previous cluster).
 *
 * @param hits Exam hints to place.
 * @param endSec Real lecture end time in seconds (must be positive).
 * @param minGapPct Minimum percentage gap between adjacent mark buttons.
 * @returns Non-overlapping mark groups in chronological order.
 */
export function groupTimelineMarks(
  hits: readonly RadarHit[],
  endSec: number,
  minGapPct: number,
): TimelineMarkGroup[] {
  if (hits.length === 0 || endSec <= 0) return [];
  const edgePct = Math.min(minGapPct / HALF, TRACK_END_PCT / HALF);
  const sorted = [...hits].sort((a, b) => a.start_sec - b.start_sec || a.id - b.id);
  const clusters: { hits: RadarHit[]; positions: number[]; centerPct: number }[] = [];

  for (const hit of sorted) {
    const rawPct = clamp((hit.start_sec / endSec) * PERCENT, 0, TRACK_END_PCT);
    const clampedPct = clamp(rawPct, edgePct, TRACK_END_PCT - edgePct);
    const last = clusters.at(-1);
    if (last && clampedPct - last.centerPct < minGapPct) {
      last.hits.push(hit);
      last.positions.push(clampedPct);
      const sum = last.positions.reduce((total, pos) => total + pos, 0);
      last.centerPct = clamp(sum / last.positions.length, edgePct, TRACK_END_PCT - edgePct);
    } else {
      clusters.push({ hits: [hit], positions: [clampedPct], centerPct: clampedPct });
    }
  }

  return clusters.map((cluster) => ({
    id: String(cluster.hits[0].id),
    hits: cluster.hits,
    startSec: cluster.hits[0].start_sec,
    centerPct: cluster.centerPct,
  }));
}

/**
 * Derive the lecture bar's topics and exam-hint marks from real lecture and analysis timestamps.
 * Returns null when the lecture has no saved analysis, no topics/hints, or no positive duration.
 *
 * @param durationSec Recorded lecture duration in seconds.
 * @param segments Transcript segments with real start and end timestamps.
 * @param analysis Saved lecture analysis, if loaded.
 * @param minMarkGapPct Minimum percentage gap between adjacent mark buttons.
 * @returns The timeline data, or null when nothing should render.
 */
export function buildLectureTimeline(
  durationSec: number,
  segments: readonly Segment[],
  analysis: LectureAnalysis | undefined,
  minMarkGapPct: number,
): LectureTimeline | null {
  if (!analysis || !hasAnalysis(analysis)) return null;
  const sections = analysis.summary?.sections ?? [];
  const hits = analysis.radar_hits;
  if (sections.length === 0 && hits.length === 0) return null;

  const segmentEnd = segments.reduce(
    (max, segment) => Math.max(max, segment.end_sec, segment.start_sec),
    0,
  );
  const itemEnd = Math.max(
    0,
    ...sections.map((section) => section.start_sec),
    ...hits.map((hit) => hit.start_sec),
  );
  const endSec = Math.max(durationSec, segmentEnd, itemEnd);
  if (!Number.isFinite(endSec) || endSec <= 0) return null;

  const indexed = sections
    .map((section, index) => ({ section, sectionNumber: index + 1 }))
    .sort((a, b) => a.section.start_sec - b.section.start_sec || a.sectionNumber - b.sectionNumber);

  const topics: TimelineTopic[] = indexed.map(({ section, sectionNumber }, index) => {
    const startSec = Math.max(0, section.start_sec);
    const isLast = index === indexed.length - 1;
    const nextStart = isLast ? endSec : Math.max(startSec, indexed[index + 1].section.start_sec);
    const startPct = clamp((startSec / endSec) * PERCENT, 0, TRACK_END_PCT);
    const remainingPct = Math.max(0, TRACK_END_PCT - startPct);
    const rawWidth = isLast
      ? remainingPct
      : clamp(((nextStart - startSec) / endSec) * PERCENT, 0, remainingPct);
    const widthPct = rawWidth > 0 ? rawWidth : Math.min(MIN_TOPIC_WIDTH_PCT, remainingPct);
    return {
      sectionNumber,
      title: section.title,
      startSec,
      segmentIndex: section.segment_index,
      startPct,
      widthPct,
    };
  });

  return {
    endSec,
    topics,
    marks: groupTimelineMarks(hits, endSec, minMarkGapPct),
  };
}

/**
 * Scroll a timeline topic's summary section into view when present in the DOM.
 *
 * @param topic The chosen timeline topic.
 * @returns True when the section anchor existed and was scrolled to.
 */
export function scrollToTimelineTopic(topic: TimelineTopic): boolean {
  const element = document.getElementById(summarySectionId(topic.sectionNumber));
  if (!element) return false;
  scrollToElement(element, "start");
  return true;
}
