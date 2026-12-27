/**
 * Reads which stored lecture or material an upload collided with.
 */
import { ApiError } from "../api/errors";
import { API_ERROR_KIND } from "../config/constants";
import { isRecord } from "./guards";

/**
 * Read a number from the detail of a 409.
 *
 * @param error Any error from an upload.
 * @param field The detail field holding the existing row's id.
 * @returns The id, or null for every other error.
 */
function conflictId(error: unknown, field: string): number | null {
  if (!(error instanceof ApiError) || error.kind !== API_ERROR_KIND.CONFLICT) return null;
  const id = isRecord(error.detail) ? error.detail[field] : null;
  return typeof id === "number" ? id : null;
}

/**
 * Find the lecture that already holds an imported transcript.
 *
 * @param error Any error from a lecture import.
 * @returns The existing lecture's id from a 409, or null for every other error.
 */
export function existingLectureId(error: unknown): number | null {
  return conflictId(error, "lecture_id");
}

/**
 * Find the material that already holds an uploaded file's text.
 *
 * @param error Any error from a material upload.
 * @returns The existing material's id from a 409, or null for every other error.
 */
export function existingMaterialId(error: unknown): number | null {
  return conflictId(error, "material_id");
}
