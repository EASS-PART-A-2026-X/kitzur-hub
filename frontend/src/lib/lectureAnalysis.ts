/**
 * Facts about a lecture's saved analysis.
 */
import type { LectureAnalysis } from "../api/types";

/**
 * Whether the lecture has any saved analysis output.
 *
 * Developer note: a migration removed summaries in the old format but kept the radar, cards and
 * tasks, so a missing summary alone does not mean the lecture was never analyzed.
 *
 * @param analysis The saved analysis.
 * @returns True when a summary, radar hit, card or task exists.
 */
export function hasAnalysis(analysis: LectureAnalysis): boolean {
  return (
    analysis.summary !== null ||
    analysis.radar_hits.length > 0 ||
    analysis.card_count > 0 ||
    (analysis.tasks ?? []).length > 0
  );
}
