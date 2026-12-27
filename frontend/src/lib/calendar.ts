/**
 * Month calendar math on "YYYY-MM-DD" wall-clock dates. Every date is read and formatted in UTC,
 * so a day never shifts with the device's time zone.
 */
import { CALENDAR_ITEM_KIND, TASK_STATUS } from "../api/generated";
import type { CalendarItem } from "../api/types";
import { DAY_MARKER, DAYS_IN_WEEK, type DayMarker, TIME_SLICE } from "../config/calendar";
import { ISO_DATE_LENGTH } from "./dates";

/** A month of a year; `month` counts from 0 like `Date`. */
export interface Month {
  year: number;
  month: number;
}

/** Width of the zero-padded month and day in "YYYY-MM-DD". */
const DATE_PART_WIDTH = 2;

/** Key prefixes of the blank cells before day 1 and after the last day. */
const BLANK_KEY = { LEAD: "lead-", TRAIL: "trail-" } as const;

/**
 * Read a date as a UTC instant at midnight.
 *
 * @param date "YYYY-MM-DD" (a longer value is cut to its date).
 * @returns The instant.
 */
function utc(date: string): Date {
  return new Date(`${date.slice(0, ISO_DATE_LENGTH)}T00:00:00Z`);
}

/**
 * Build a "YYYY-MM-DD" date.
 *
 * @param year Full year.
 * @param month Month from 0.
 * @param day Day of the month from 1.
 * @returns The date.
 */
function isoDate(year: number, month: number, day: number): string {
  const pad = (value: number) => String(value).padStart(DATE_PART_WIDTH, "0");
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

/**
 * The month a date falls in.
 *
 * @param date "YYYY-MM-DD".
 * @returns Its month.
 */
export function monthOf(date: string): Month {
  const instant = utc(date);
  return { year: instant.getUTCFullYear(), month: instant.getUTCMonth() };
}

/**
 * Move a month forward or back.
 *
 * @param from The start month.
 * @param delta Months to move; negative goes back.
 * @returns The new month (the year rolls over).
 */
export function shiftMonth(from: Month, delta: number): Month {
  const instant = new Date(Date.UTC(from.year, from.month + delta, 1));
  return { year: instant.getUTCFullYear(), month: instant.getUTCMonth() };
}

/**
 * Whether two months are the same.
 *
 * @param a One month.
 * @param b The other.
 * @returns True for the same year and month.
 */
export function sameMonth(a: Month, b: Month): boolean {
  return a.year === b.year && a.month === b.month;
}

/** One cell of a month grid: a date, or a blank before day 1 or after the last day. */
interface MonthCell {
  /** Stable React key: the date, or the blank's place. */
  key: string;
  /** The date, or `null` for a blank. */
  date: string | null;
}

/**
 * The cells of a month grid, Sunday first: blanks before day 1, every date, then blanks that
 * fill the last week.
 *
 * @param of The month.
 * @returns The cells in grid order.
 */
export function monthCells(of: Month): MonthCell[] {
  const firstWeekday = new Date(Date.UTC(of.year, of.month, 1)).getUTCDay();
  const length = new Date(Date.UTC(of.year, of.month + 1, 0)).getUTCDate();
  const trailing = (DAYS_IN_WEEK - ((firstWeekday + length) % DAYS_IN_WEEK)) % DAYS_IN_WEEK;
  const blanks = (side: string, count: number): MonthCell[] =>
    Array.from({ length: count }, (_, index) => ({ key: `${side}${index}`, date: null }));
  const days = Array.from({ length }, (_, index) => {
    const date = isoDate(of.year, of.month, index + 1);
    return { key: date, date };
  });
  return [...blanks(BLANK_KEY.LEAD, firstWeekday), ...days, ...blanks(BLANK_KEY.TRAIL, trailing)];
}

/**
 * Group items by their date.
 *
 * @param items Calendar items, already in display order.
 * @returns Each date's items, in the same order.
 */
export function itemsByDate(items: CalendarItem[]): Map<string, CalendarItem[]> {
  const byDate = new Map<string, CalendarItem[]>();
  for (const item of items) byDate.set(item.date, [...(byDate.get(item.date) ?? []), item]);
  return byDate;
}

/**
 * The day whose agenda a month opens on, so the text under the grid always belongs to that month.
 *
 * @param of The month on screen.
 * @param items Calendar items, in any order.
 * @param today Today's date.
 * @returns Today in its own month, else the month's first day with an item, else its first day.
 */
export function openingDay(of: Month, items: CalendarItem[], today: string): string {
  if (sameMonth(of, monthOf(today))) return today;
  const dates = items.map((item) => item.date).filter((date) => sameMonth(of, monthOf(date)));
  return dates.sort()[0] ?? isoDate(of.year, of.month, 1);
}

/**
 * Whether a task item is past its day and still open.
 *
 * @param item A calendar item.
 * @param today Today's date.
 * @returns True for an open task dated before today.
 */
export function isOverdue(item: CalendarItem, today: string): boolean {
  return (
    item.kind === CALENDAR_ITEM_KIND.TASK &&
    item.task_status !== TASK_STATUS.DONE &&
    item.date < today
  );
}

/**
 * The marker a day shows under its number.
 *
 * @param items That day's items.
 * @param today Today's date.
 * @returns The strongest marker, or `null` for a free day.
 */
export function dayMarker(items: CalendarItem[], today: string): DayMarker | null {
  if (items.length === 0) return null;
  if (items.some((item) => item.kind === CALENDAR_ITEM_KIND.EXAM)) return DAY_MARKER.EXAM;
  if (items.some((item) => isOverdue(item, today))) return DAY_MARKER.OVERDUE;
  return DAY_MARKER.TASK;
}

/**
 * The month and year as a heading, such as "דצמבר 2026".
 *
 * @param of The month.
 * @param language UI language code.
 * @returns The label.
 */
export function formatMonth(of: Month, language: string): string {
  return new Intl.DateTimeFormat(language, {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(of.year, of.month, 1)));
}

/**
 * A day as a full heading, such as "יום רביעי, 30 בדצמבר".
 *
 * @param date "YYYY-MM-DD".
 * @param language UI language code.
 * @returns The label.
 */
export function formatDayHeading(date: string, language: string): string {
  return new Intl.DateTimeFormat(language, {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(utc(date));
}

/**
 * The day of the month of a date.
 *
 * @param date "YYYY-MM-DD".
 * @returns 1 to 31.
 */
export function dayOfMonth(date: string): number {
  return utc(date).getUTCDate();
}

/**
 * The wall-clock time of a deadline.
 *
 * @param dueAt "YYYY-MM-DDTHH:mm[:ss]".
 * @returns "HH:mm".
 */
export function deadlineTime(dueAt: string): string {
  return dueAt.slice(TIME_SLICE.START, TIME_SLICE.END);
}
