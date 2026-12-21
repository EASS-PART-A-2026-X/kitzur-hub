/**
 * Export a task deadline to a calendar: a Google Calendar link or an iCalendar (.ics) file.
 * Deadlines are Israel wall-clock values, so events are all-day on the written date, never shifted.
 */
import {
  GOOGLE_CALENDAR_ACTION,
  GOOGLE_CALENDAR_URL,
  ICS,
  ICS_LINE_OCTETS,
  ICS_PRODID,
} from "../config/calendar";

/** The "YYYY-MM-DD" prefix of a wall-clock date or datetime. */
const DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})/;

/** iCalendar dates write the year as four digits and the month and day as two. */
const YEAR_DIGITS = 4;
const DATE_PART_DIGITS = 2;

/** Let the browser start the download before the object URL is released. */
const REVOKE_DELAY_MS = 0;

/** Separator between the start and end dates in Google's `dates` param. */
const GOOGLE_DATES_SEPARATOR = "/";

/** One all-day event to export. */
interface IcsEventInput {
  uid: string;
  title: string;
  dueAt: string;
  /** Current instant, for DTSTAMP (injectable for tests). */
  now: Date;
}

/**
 * Read the calendar date of a wall-clock value as a UTC midnight, so date math ignores the device zone.
 *
 * @param dueAt "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm[:ss]".
 * @returns The date at 00:00 UTC.
 */
function utcDay(dueAt: string): Date {
  const match = DATE_PREFIX.exec(dueAt);
  if (!match) throw new RangeError(dueAt);
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  // Date.UTC silently rolls impossible dates over (Feb 31 becomes Mar 3), so reject them instead.
  if (compactDate(date) !== `${year}${month}${day}`) throw new RangeError(dueAt);
  return date;
}

/**
 * Format a UTC day as a compact iCalendar date.
 *
 * @param date A UTC midnight.
 * @returns "YYYYMMDD".
 */
function compactDate(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(YEAR_DIGITS, "0");
  return `${year}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}`;
}

/**
 * Pad a month or day number to two digits.
 *
 * @param value 1 to 31.
 * @returns "01" to "31".
 */
function pad2(value: number): string {
  return String(value).padStart(DATE_PART_DIGITS, "0");
}

/**
 * The all-day range of a deadline: the due date and the next day (end is exclusive in both formats).
 *
 * @param dueAt Wall-clock deadline.
 * @returns Start and end as "YYYYMMDD".
 */
function allDayRange(dueAt: string): { start: string; end: string } {
  const start = utcDay(dueAt);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start: compactDate(start), end: compactDate(end) };
}

/**
 * Build a Google Calendar link that prefills an all-day event on the due date.
 *
 * @param title Event title.
 * @param dueAt Wall-clock deadline.
 * @returns The template URL.
 */
export function googleCalendarUrl(title: string, dueAt: string): string {
  const { start, end } = allDayRange(dueAt);
  const params = new URLSearchParams({
    action: GOOGLE_CALENDAR_ACTION,
    text: title,
    dates: `${start}${GOOGLE_DATES_SEPARATOR}${end}`,
  });
  return `${GOOGLE_CALENDAR_URL}?${params.toString()}`;
}

/**
 * Escape a TEXT value for iCalendar (RFC 5545 section 3.3.11).
 *
 * @param text Raw text.
 * @returns Text with backslash, semicolon, comma and newlines escaped.
 */
function escapeIcsText(text: string): string {
  // Backslash goes first, or it would double the backslashes the later escapes add.
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Fold a content line at 75 octets, continuing with CRLF and a space. Splits on code points so a
 * multi-byte Hebrew letter is never cut in half.
 *
 * @param line One unfolded content line.
 * @returns The folded line.
 */
function foldLine(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    // Continuation lines start with a space, which counts toward their 75 octets.
    const limit = parts.length === 0 ? ICS_LINE_OCTETS : ICS_LINE_OCTETS - 1;
    if (octets + size > limit) {
      parts.push(current);
      current = "";
      octets = 0;
    }
    current += char;
    octets += size;
  }
  parts.push(current);
  return parts.join(`${ICS.CRLF}${ICS.FOLD_INDENT}`);
}

/**
 * Format an instant as an iCalendar UTC date-time.
 *
 * @param now The instant.
 * @returns "YYYYMMDDTHHMMSSZ".
 */
function icsTimestamp(now: Date): string {
  return now
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replace(/[-:]/g, "");
}

/**
 * Build an iCalendar file with one all-day event on the due date.
 *
 * @param input Event UID, title, deadline and the current instant.
 * @returns The file text, CRLF line endings.
 */
export function icsEvent({ uid, title, dueAt, now }: IcsEventInput): string {
  const { start, end } = allDayRange(dueAt);
  const lines = [
    ICS.BEGIN_CALENDAR,
    ICS.VERSION,
    `${ICS.PRODID}${ICS_PRODID}`,
    ICS.CALSCALE,
    ICS.BEGIN_EVENT,
    `${ICS.UID}${uid}`,
    `${ICS.DTSTAMP}${icsTimestamp(now)}`,
    `${ICS.DTSTART_DATE}${start}`,
    `${ICS.DTEND_DATE}${end}`,
    `${ICS.SUMMARY}${escapeIcsText(title)}`,
    ICS.END_EVENT,
    ICS.END_CALENDAR,
  ];
  return `${lines.map(foldLine).join(ICS.CRLF)}${ICS.CRLF}`;
}

/**
 * Save text as a file through a temporary object URL and anchor click.
 *
 * @param filename Suggested file name.
 * @param text File contents.
 * @param mime MIME type of the file.
 */
export function downloadText(filename: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
