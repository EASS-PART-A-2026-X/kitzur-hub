/**
 * Date helpers. Deadlines are stored as Israel wall-clock time without a zone
 * ("2026-11-09T23:59:00"), so they are formatted as written, never converted.
 */
import { TIME_ZONE } from "../config/constants";

const DAY_MS = 86_400_000;

/** Lengths of the ISO prefixes "YYYY-MM-DD", "YYYY-MM-DDTHH:mm" and "YYYY-MM-DDTHH:mm:ss". */
export const ISO_DATE_LENGTH = 10;
const ISO_MINUTES_LENGTH = 16;
const ISO_SECONDS_LENGTH = 19;

/** Any locale with ASCII digits works: the result is cut into an ISO value, never shown. */
const CLOCK_LOCALE = "en-GB";

/**
 * Today's date in Israel, whatever the device's time zone.
 *
 * @param now Current instant (injectable for tests).
 * @returns The date as YYYY-MM-DD.
 */
export function todayInIsrael(now: Date = new Date()): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);
}

/**
 * Whole calendar days from today (Israel) to a local date or datetime.
 *
 * @param local A "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm[:ss]" wall-clock value.
 * @param now Current instant (injectable for tests).
 * @returns 0 for today, 1 for tomorrow, negative when overdue.
 */
export function daysUntil(local: string, now: Date = new Date()): number {
  const target = Date.parse(`${local.slice(0, ISO_DATE_LENGTH)}T00:00:00Z`);
  const today = Date.parse(`${todayInIsrael(now)}T00:00:00Z`);
  return Math.round((target - today) / DAY_MS);
}

/**
 * Spell a wall-clock value out in words, without shifting it to the device's zone. Only for
 * confirming a date input, where day and month could be mixed up; elsewhere use formatDate.
 *
 * @param local "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm[:ss]".
 * @param language UI language code.
 * @returns A localized date, plus the time when one is present.
 */
export function formatDateInWords(local: string, language: string): string {
  const hasTime = local.length > ISO_DATE_LENGTH;
  // Reading the wall-clock value as UTC and formatting in UTC keeps it unchanged.
  const instant = new Date(
    hasTime ? `${local.slice(0, ISO_SECONDS_LENGTH)}Z` : `${local}T00:00:00Z`,
  );
  return new Intl.DateTimeFormat(language, {
    timeZone: "UTC",
    dateStyle: "long",
    ...(hasTime ? { timeStyle: "short" } : {}),
  }).format(instant);
}

/**
 * The app's one date style. A value with a time always shows it, so no deadline loses its hour.
 *
 * @param local "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm[:ss]", shown as written (no zone shift).
 * @returns "DD.MM.YYYY" or "DD.MM.YYYY, HH:mm".
 */
export function formatDate(local: string): string {
  const [year, month, day] = local.slice(0, ISO_DATE_LENGTH).split("-");
  const time = local.slice(ISO_DATE_LENGTH + 1, ISO_MINUTES_LENGTH);
  const date = `${day}.${month}.${year}`;
  return time ? `${date}, ${time}` : date;
}

/**
 * Convert an API datetime to the value a datetime-local input expects.
 *
 * @param local API value or null.
 * @returns "YYYY-MM-DDTHH:mm", or "" for none.
 */
export function toDateTimeInput(local: string | null | undefined): string {
  return local ? local.slice(0, ISO_MINUTES_LENGTH) : "";
}

/**
 * Convert a date or datetime-local input value to an API value.
 *
 * @param value Input value.
 * @returns The value, or null when the input is empty.
 */
export function fromInput(value: string): string | null {
  return value.trim() === "" ? null : value;
}

/**
 * Format a real instant (with a time zone, e.g. a server timestamp) as an Israeli date.
 *
 * @param iso ISO timestamp with an offset or "Z".
 * @returns "DD.MM.YYYY".
 */
export function formatInstantDate(iso: string): string {
  return formatDate(todayInIsrael(new Date(iso)));
}

/**
 * Format a real instant (with a time zone) as an Israeli date and time.
 *
 * @param iso ISO timestamp with an offset or "Z".
 * @returns "DD.MM.YYYY, HH:mm".
 */
export function formatInstantDateTime(iso: string): string {
  const at = new Date(iso);
  return formatDate(`${todayInIsrael(at)}T${formatClockTime(at, CLOCK_LOCALE)}`);
}

/**
 * Format an instant as an Israeli 24-hour clock time with seconds, for timelines.
 *
 * @param at The instant.
 * @param language UI language code.
 * @returns For example "14:02:11".
 */
export function formatClockTime(at: Date, language: string): string {
  return new Intl.DateTimeFormat(language, {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(at);
}
