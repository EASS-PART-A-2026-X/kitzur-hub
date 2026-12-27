/**
 * Facts about a lecture's saved analysis, and the ids of its summary's topics.
 */
import type { LectureAnalysis, SummarySection } from "../api/types";

/** Start of a topic card's DOM id. */
const SECTION_ID_PREFIX = "kh-sum-s";

/**
 * Whether the lecture has any saved analysis output.
 *
 * Developer note: a migration removed summaries in the old format but kept the radar and tasks, so
 * a missing summary alone does not mean the lecture was never analyzed. Practice cards do not
 * count: the student can generate them for a lecture that was never analyzed.
 *
 * @param analysis The saved analysis.
 * @returns True when a summary, radar hit or task exists.
 */
export function hasAnalysis(analysis: LectureAnalysis): boolean {
  return (
    analysis.summary !== null || analysis.radar_hits.length > 0 || (analysis.tasks ?? []).length > 0
  );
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
