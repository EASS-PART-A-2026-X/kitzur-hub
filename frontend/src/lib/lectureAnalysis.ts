/**
 * Facts about a lecture's saved analysis.
 */
import type { LectureAnalysis, SummarySection } from "../api/types";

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
