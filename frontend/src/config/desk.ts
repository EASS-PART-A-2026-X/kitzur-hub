/**
 * Desk constants: exam-week thresholds, deadline list cap and lecture row formatting.
 */

/** Maximum number of upcoming deadlines shown on the course Desk. */
export const DESK_DEADLINES_LIMIT = 3;

/** Days before the exam (0 to 7 inclusive) when exam-prep priority governs the next step. */
export const EXAM_PREP_DAYS = 7;

/** Tasks due today (0) or tomorrow (1) still outrank exam-week steps. */
export const TASK_IMMINENT_DAYS = 1;

/** Zero-padded width of lecture numbers in the Desk table ("01", "02"). */
export const LECTURE_INDEX_DIGITS = 2;

/** Kind of row in the Desk's upcoming deadlines list. */
export const DEADLINE_KIND = {
  TASK: "task",
  EXAM: "exam",
} as const;
