/**
 * Deterministic course colour slot picker. Maps a course id onto one of six curated ink tones
 * defined in `tokens.css` and `course-tones.css`.
 */

/** Number of course colour slots defined in tokens.css (`--kh-course-0` through `--kh-course-5`). */
const COURSE_TONE_COUNT = 6;

/**
 * Pick the stable colour slot (0..5) for a course id.
 *
 * @param courseId Numeric course id.
 * @returns Slot index in [0, 5] for `data-course-tone`.
 */
export function courseTone(courseId: number): number {
  const normalized = Math.trunc(courseId);
  return ((normalized % COURSE_TONE_COUNT) + COURSE_TONE_COUNT) % COURSE_TONE_COUNT;
}
