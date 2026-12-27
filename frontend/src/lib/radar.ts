/**
 * Pure helpers for the course-wide exam radar.
 */
import type { CourseRadarHit } from "../api/types";

/**
 * The grouping key of a radar topic: lowercase with whitespace collapsed. Mirrors
 * `match_key` in `backend/app/match_key.py`, so a weighted topic matches every hit the
 * server counted under it even when their spelling differs in case or spacing. Both sides are
 * tested on `backend/tests/fixtures/radar_topic_pairs.json`.
 *
 * @param topic A topic as written by the model.
 * @returns The key.
 */
function radarTopicKey(topic: string): string {
  return topic.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
}

/**
 * The hits under any of the chosen topics, or all of them when no topic is chosen.
 *
 * @param hits Every hit of the course.
 * @param topics The chosen topics.
 * @returns The hits to show, in the server's order.
 */
export function hitsOfTopics(
  hits: readonly CourseRadarHit[],
  topics: readonly string[],
): readonly CourseRadarHit[] {
  if (topics.length === 0) return hits;
  const keys = new Set(topics.map(radarTopicKey));
  return hits.filter((hit) => keys.has(radarTopicKey(hit.topic)));
}
