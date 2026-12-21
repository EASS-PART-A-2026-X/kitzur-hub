/**
 * Calendar export helpers: Google Calendar links and iCalendar files for task deadlines.
 */
import { describe, expect, it } from "vitest";
import { ICS_LINE_OCTETS } from "../src/config/calendar";
import { googleCalendarUrl, icsEvent } from "../src/lib/calendarExport";

const NOW = new Date("2026-12-20T10:30:45.123Z");

/**
 * Read the query params of a Google Calendar link.
 *
 * @param url The link.
 * @returns Its params.
 */
function paramsOf(url: string): URLSearchParams {
  return new URL(url).searchParams;
}

describe("googleCalendarUrl", () => {
  it("prefills an all-day event on the due date", () => {
    const url = googleCalendarUrl("EX1: Backend & API", "2026-11-09T23:59:00");
    expect(url.startsWith("https://calendar.google.com/calendar/render?")).toBe(true);
    const params = paramsOf(url);
    expect(params.get("action")).toBe("TEMPLATE");
    expect(params.get("text")).toBe("EX1: Backend & API");
    expect(params.get("dates")).toBe("20261109/20261110");
  });

  it("rolls the end date over months and years", () => {
    expect(paramsOf(googleCalendarUrl("a", "2026-01-31")).get("dates")).toBe("20260131/20260201");
    expect(paramsOf(googleCalendarUrl("a", "2026-12-31T23:59:00")).get("dates")).toBe(
      "20261231/20270101",
    );
    expect(paramsOf(googleCalendarUrl("a", "2028-02-28")).get("dates")).toBe("20280228/20280229");
  });

  it("rejects impossible dates instead of rolling them over", () => {
    expect(() => googleCalendarUrl("a", "2026-02-31")).toThrow(RangeError);
    expect(() => googleCalendarUrl("a", "not a date")).toThrow(RangeError);
  });
});

describe("icsEvent", () => {
  it("writes one all-day event with CRLF line endings", () => {
    const ics = icsEvent({
      uid: "task-10@kitzurhub",
      title: "EX1",
      dueAt: "2026-11-09T23:59:00",
      now: NOW,
    });
    const lines = ics.split("\r\n");
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(lines).toContain("VERSION:2.0");
    expect(lines.some((line) => line.startsWith("PRODID:"))).toBe(true);
    expect(lines).toContain("UID:task-10@kitzurhub");
    expect(lines).toContain("DTSTAMP:20261220T103045Z");
    expect(lines).toContain("DTSTART;VALUE=DATE:20261109");
    expect(lines).toContain("DTEND;VALUE=DATE:20261110");
    expect(lines).toContain("SUMMARY:EX1");
    expect(lines.at(-2)).toBe("END:VCALENDAR");
  });

  it("escapes the summary", () => {
    const raw = icsEvent({ uid: "u", title: "a\\b;c,d\ne\r\nf\rg", dueAt: "2026-11-09", now: NOW });
    expect(raw).toContain("SUMMARY:a\\\\b\\;c\\,d\\ne\\nf\\ng\r\n");
    const ics = icsEvent({ uid: "u", title: "תרגיל 1, חלק; א", dueAt: "2026-11-09", now: NOW });
    expect(ics).toContain("SUMMARY:תרגיל 1\\, חלק\\; א\r\n");
  });

  it("folds long lines at 75 octets without splitting a Hebrew letter", () => {
    const title = "מטלה ארוכה מאוד ".repeat(10);
    const ics = icsEvent({ uid: "u", title, dueAt: "2026-11-09", now: NOW });
    const encoder = new TextEncoder();
    for (const line of ics.split("\r\n")) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(ICS_LINE_OCTETS);
    }
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain(`SUMMARY:${title}\r\n`);
  });
});
