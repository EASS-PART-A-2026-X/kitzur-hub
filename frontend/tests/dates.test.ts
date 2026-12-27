/**
 * Date helpers: Israel calendar days and wall-clock formatting.
 */
import { describe, expect, it } from "vitest";
import {
  daysUntil,
  formatClockTime,
  formatDate,
  formatDateInWords,
  formatInstantDate,
  formatInstantDateTime,
  fromInput,
  toDateTimeInput,
  todayInIsrael,
} from "../src/lib/dates";

// 22:30 UTC on 8 Nov is already 9 Nov in Israel (UTC+2).
const LATE_EVENING_UTC = new Date("2026-11-08T22:30:00Z");

describe("dates", () => {
  it("shows an instant as an Israeli 24-hour clock time with seconds", () => {
    expect(formatClockTime(new Date("2026-12-16T22:02:11Z"), "he")).toBe("00:02:11");
  });

  it("uses the Israeli calendar day, not the device's", () => {
    expect(todayInIsrael(LATE_EVENING_UTC)).toBe("2026-11-09");
    expect(daysUntil("2026-11-09T23:59:00", LATE_EVENING_UTC)).toBe(0);
    expect(daysUntil("2026-11-10", LATE_EVENING_UTC)).toBe(1);
    expect(daysUntil("2026-11-01T10:00:00", LATE_EVENING_UTC)).toBe(-8);
  });

  it("spells a chosen date out in words exactly as stored", () => {
    expect(formatDateInWords("2026-11-09T23:59", "en-GB")).toBe("9 November 2026 at 23:59");
    expect(formatDateInWords("2027-02-01", "en-GB")).toBe("1 February 2027");
  });

  it("converts between API values and input values", () => {
    expect(toDateTimeInput("2026-11-09T23:59:00")).toBe("2026-11-09T23:59");
    expect(toDateTimeInput(null)).toBe("");
    expect(fromInput("  ")).toBeNull();
    expect(fromInput("2026-11-09T23:59")).toBe("2026-11-09T23:59");
  });

  it("writes every date in one style, with the hour whenever there is one", () => {
    expect(formatDate("2026-12-22")).toBe("22.12.2026");
    expect(formatDate("2026-12-08T23:59:00")).toBe("08.12.2026, 23:59");
    expect(formatInstantDate("2026-11-08T22:30:00Z")).toBe("09.11.2026");
    expect(formatInstantDateTime("2026-11-08T22:30:00Z")).toBe("09.11.2026, 00:30");
  });
});
