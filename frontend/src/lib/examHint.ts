/**
 * What an exam hint may claim, by who said its words.
 */
import { SPEAKER_ROLE } from "../api/generated";
import type { SpeakerRole } from "../api/types";

/**
 * Whether a hint quotes a student. Its written reason credits the lecturer, so it is not shown; a
 * voice the transcript does not name proves nothing either way and keeps the hint as it is.
 *
 * @param speaker Who said the quote.
 * @returns True for a student's words.
 */
export function isAskedInClass(speaker: SpeakerRole): boolean {
  return speaker === SPEAKER_ROLE.STUDENT;
}
