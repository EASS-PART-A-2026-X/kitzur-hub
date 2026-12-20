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

/** Google Calendar's event template endpoint: it prefills a new event from query params. */
export const GOOGLE_CALENDAR_URL = "https://calendar.google.com/calendar/render";

/** Query values Google Calendar's template endpoint expects. */
export const GOOGLE_CALENDAR_ACTION = "TEMPLATE";

/** MIME type of an iCalendar file, UTF-8 so Hebrew titles survive the download. */
export const ICS_MIME = "text/calendar;charset=utf-8";

/** File extension of an iCalendar download. */
export const ICS_EXTENSION = ".ics";

/** Identifies this app as the producer of exported iCalendar files (RFC 5545 PRODID). */
export const ICS_PRODID = "-//KitzurHub//Tasks//HE";

/** Domain part of exported event UIDs, so a re-import updates the same event instead of duplicating it. */
export const ICS_UID_DOMAIN = "kitzurhub";

/** Prefix of task export file names and event UIDs ("task-10.ics", "task-10@kitzurhub"). */
export const TASK_EXPORT_PREFIX = "task-";

/** RFC 5545 protocol tokens of a one-event iCalendar file. */
export const ICS = {
  BEGIN_CALENDAR: "BEGIN:VCALENDAR",
  END_CALENDAR: "END:VCALENDAR",
  BEGIN_EVENT: "BEGIN:VEVENT",
  END_EVENT: "END:VEVENT",
  VERSION: "VERSION:2.0",
  CALSCALE: "CALSCALE:GREGORIAN",
  PRODID: "PRODID:",
  UID: "UID:",
  DTSTAMP: "DTSTAMP:",
  DTSTART_DATE: "DTSTART;VALUE=DATE:",
  DTEND_DATE: "DTEND;VALUE=DATE:",
  SUMMARY: "SUMMARY:",
  /** Content lines are separated by CRLF. */
  CRLF: "\r\n",
  /** A folded continuation line starts with one space. */
  FOLD_INDENT: " ",
} as const;

/** RFC 5545 folds content lines longer than 75 octets. */
export const ICS_LINE_OCTETS = 75;
