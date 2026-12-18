/**
 * Calendar and Control Center constants: grid shape, weekday order, day markers and the rail.
 */

/** Columns of the month grid, one per weekday. */
export const DAYS_IN_WEEK = 7;

/** Weekday label keys from Sunday to Saturday, in grid column order (RTL puts Sunday on the right). */
export const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

/** The cue under a day number: an exam wins over an overdue task, which wins over a plain task. */
export const DAY_MARKER = { EXAM: "exam", OVERDUE: "overdue", TASK: "task" } as const;

/** One day marker. */
export type DayMarker = (typeof DAY_MARKER)[keyof typeof DAY_MARKER];

/** Where the calendar sits: the course rail beside the page, or wide in the Control Center. */
export const CALENDAR_VARIANT = { RAIL: "rail", WIDE: "wide" } as const;

/** One calendar placement. */
export type CalendarVariant = (typeof CALENDAR_VARIANT)[keyof typeof CALENDAR_VARIANT];

/**
 * Below this width the course rail starts folded, so wide pages (mock exams, practice) and
 * phones keep their full width. Matches the frame breakpoint in frame.css.
 */
export const CALENDAR_RAIL_FOLD_QUERY = "(max-width: 72em)";

/** Character range of "HH:mm" inside a "YYYY-MM-DDTHH:mm:ss" deadline. */
export const TIME_SLICE = { START: 11, END: 16 } as const;
