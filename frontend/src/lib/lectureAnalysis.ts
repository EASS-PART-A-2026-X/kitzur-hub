/**
 * Facts about a lecture's saved analysis, and the ids of its summary's topics.
 */
import type { LectureAnalysis, SummarySection } from "../api/types";

/** Start of a topic card's DOM id. */
const SECTION_ID_PREFIX = "kh-sum-s";

/**
 * Whether the lecture has any saved analysis output, computed on the server so list and detail
 * views share one source of truth.
 *
 * @param analysis The saved analysis.
 * @returns True when the backend marked the lecture analyzed.
 */
export function hasAnalysis(analysis: LectureAnalysis): boolean {
  return analysis.analyzed;
}

/**
 * What identifies a summary topic: its segment and title. Two topics of one summary may share
 * it, so lists key by it through `keyed`.
 *
 * @param section The summary topic.
 * @returns The key, such as `12-Binary search`.
 */
export function sectionKey(section: SummarySection): string {
  return `${section.segment_index}-${section.title}`;
}

/** Where a summary topic is: its card's 1-based number and its first transcript block. */
export interface TopicPlace {
  sectionNumber: number;
  segmentIndex: number;
}

/**
 * Find the summary topic that covers a transcript block: the last one starting at or before it.
 *
 * @param sections The summary's topics.
 * @param segmentIndex The transcript block.
 * @returns The topic's place, or null when the block comes before every topic.
 */
export function topicOfSegment(
  sections: readonly SummarySection[],
  segmentIndex: number,
): TopicPlace | null {
  return sections
    .map((section, index) => ({ sectionNumber: index + 1, segmentIndex: section.segment_index }))
    .filter((topic) => topic.segmentIndex <= segmentIndex)
    .reduce<TopicPlace | null>(
      (last, topic) => (last === null || topic.segmentIndex >= last.segmentIndex ? topic : last),
      null,
    );
}

/**
 * The DOM id of a topic card, shared by the cards and the timeline that scrolls to them.
 *
 * @param number The card's 1-based number.
 * @returns The id, such as `kh-sum-s2`.
 */
export function summarySectionId(number: number): string {
  return `${SECTION_ID_PREFIX}${number}`;
}
