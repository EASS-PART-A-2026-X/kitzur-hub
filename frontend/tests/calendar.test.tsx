/**
 * The course calendar rail: month grid, day markers, the day agenda and month navigation.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ROUTES } from "../src/config/constants";
import { EXAM_ITEM, OVERDUE_ITEM, TASK_ITEM } from "./calendarFixtures";
import { serveFrame } from "./msw/frame";
import { renderRoute } from "./render";

// 2026-12-10 12:00 in Israel (UTC+2 in December), a Thursday.
const NOW = new Date("2026-12-10T10:00:00Z");

/** The calendar section of the course rail. */
const calendar = () => screen.findByRole("region", { name: "לוח שנה ומשימות" });

beforeEach(() => {
  // Only Date is faked, so MSW and React keep their real timers.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => vi.useRealTimers());

describe("Course calendar", () => {
  it("shows the month, the weekdays from Sunday, and today selected", async () => {
    serveFrame();
    renderRoute("/courses/1");
    const region = await calendar();
    expect(within(region).getByText("דצמבר 2026")).toBeInTheDocument();
    expect(await within(region).findByText("יום א'")).toBeInTheDocument();
    expect(within(region).getByText("שבת")).toBeInTheDocument();
    const today = await within(region).findByRole("button", { name: "יום חמישי, 10 בדצמבר" });
    expect(today).toHaveAttribute("aria-current", "date");
    expect(today).toHaveAttribute("aria-pressed", "true");
    expect(within(region).getByRole("heading", { name: "יום חמישי, 10 בדצמבר" })).toBeVisible();
    expect(within(region).getByText("אין משימות או מבחנים ביום הזה.")).toBeInTheDocument();
    // Today's own month needs no "today" jump.
    expect(within(region).queryByRole("button", { name: "היום" })).not.toBeInTheDocument();
  });

  it("marks task and overdue days and lists a day's tasks with a link to the tasks page", async () => {
    serveFrame({ calendar: [OVERDUE_ITEM, TASK_ITEM] });
    renderRoute("/courses/1");
    const region = await calendar();
    const overdue = await within(region).findByRole("button", {
      name: "יום שלישי, 8 בדצמבר, יש משימה באיחור ביום הזה",
    });
    expect(overdue).toHaveAttribute("data-marker", "overdue");
    const due = within(region).getByRole("button", {
      name: "יום רביעי, 30 בדצמבר, יש משימה ביום הזה",
    });
    await userEvent.click(due);
    expect(due).toHaveAttribute("aria-pressed", "true");
    expect(within(region).getByRole("heading", { name: "יום רביעי, 30 בדצמבר" })).toBeVisible();
    const item = within(region).getByRole("link", { name: /EX1: Backend/ });
    expect(item).toHaveAttribute("href", ROUTES.section(1, "tasks"));
    expect(within(item).getByText("23:59")).toHaveAttribute("dir", "ltr");
    expect(within(item).getByText("לביצוע")).toBeInTheDocument();
    expect(within(item).getByText("20% מהציון")).toBeInTheDocument();
    // A single course's rail does not tag items with their course.
    expect(within(item).queryByText("EASS")).not.toBeInTheDocument();
  });

  it("moves between months, marks an exam day and jumps back to today", async () => {
    serveFrame({ calendar: [{ ...EXAM_ITEM, course_id: 1 }] });
    renderRoute("/courses/1");
    const region = await calendar();
    await within(region).findByRole("button", { name: /10 בדצמבר/ });
    await userEvent.click(within(region).getByRole("button", { name: "החודש הבא" }));
    expect(within(region).getByText("ינואר 2027")).toBeInTheDocument();
    const exam = within(region).getByRole("button", { name: /15 בינואר, יש מבחן ביום הזה/ });
    await userEvent.click(exam);
    const item = within(region).getByRole("link", { name: /מבחן/ });
    expect(item).toHaveAttribute("href", ROUTES.course(1));
    await userEvent.click(within(region).getByRole("button", { name: "היום" }));
    expect(within(region).getByText("דצמבר 2026")).toBeInTheDocument();
    expect(within(region).getByRole("heading", { name: "יום חמישי, 10 בדצמבר" })).toBeVisible();
    await userEvent.click(within(region).getByRole("button", { name: "החודש הקודם" }));
    expect(within(region).getByText("נובמבר 2026")).toBeInTheDocument();
  });

  it("folds and unfolds the rail", async () => {
    serveFrame();
    renderRoute("/courses/1");
    await calendar();
    const toggle = screen.getByRole("button", { name: "הסתרת לוח השנה" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(toggle);
    expect(screen.queryByRole("region", { name: "לוח שנה ומשימות" })).not.toBeInTheDocument();
    const show = screen.getByRole("button", { name: "הצגת לוח השנה" });
    expect(show).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(show);
    expect(await calendar()).toBeInTheDocument();
  });
});
