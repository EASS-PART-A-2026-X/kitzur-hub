/**
 * Deep links into a lecture transcript.
 */
import type { Segment } from "../api/types";
import { SEARCH_PARAMS } from "../config/constants";

/**
 * Find the transcript block a deep link points at.
 *
 * @param segments The transcript.
 * @param params URL search params: `seg` (block index) or, as a fallback, `t` (seconds).
 * @returns The block's index, or null when the link holds no valid target.
 */
export function linkedSegment(segments: Segment[], params: URLSearchParams): number | null {
  const seg = Number(params.get(SEARCH_PARAMS.segment) ?? Number.NaN);
  if (Number.isInteger(seg) && seg >= 0 && seg < segments.length) return seg;
  const seconds = Number(params.get(SEARCH_PARAMS.time) ?? Number.NaN);
  if (!Number.isFinite(seconds) || seconds < 0 || segments.length === 0) return null;
  // The last block that starts at or before the time; the first one for earlier times.
  let index = 0;
  while (index + 1 < segments.length && segments[index + 1].start_sec <= seconds) index += 1;
  return index;
}
