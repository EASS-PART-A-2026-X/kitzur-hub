/**
 * Reads which lecture an import collided with.
 */
import { ApiError } from "../api/errors";
import { API_ERROR_KIND } from "../config/constants";
import { isRecord } from "./guards";

/**
 * Find the lecture that already holds an imported transcript.
 *
 * @param error Any error from a lecture import.
 * @returns The existing lecture's id from a 409, or null for every other error.
 */
export function existingLectureId(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.kind !== API_ERROR_KIND.CONFLICT) return null;
  const id = isRecord(error.detail) ? error.detail.lecture_id : null;
  return typeof id === "number" ? id : null;
}
