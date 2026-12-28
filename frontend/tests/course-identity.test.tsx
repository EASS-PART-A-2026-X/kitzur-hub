/**
 * One colour per course: its Home card, missions, calendar items, switcher entries and Desk header
 * all carry the same `data-course-tone`.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Course } from "../src/api/types";
import { ROUTES } from "../src/config/constants";
import { courseTone } from "../src/lib/courseColor";
import { EXAM_ITEM, TASK_ITEM } from "./calendarFixtures";
import { COURSE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { renderRoute } from "./render";

// 2026-12-10 12:00 in Israel (UTC+2 in December).
const NOW = new Date("2026-12-10T10:00:00Z");
const TODAY = "2026-12-10";
const TONE_ATTRIBUTE = "data-course-tone";
const OTHER: Course = { ...COURSE, id: 2, name: "אלגוריתמים 1", code: "ALG1" };
const TONE = String(courseTone(COURSE.id));
const OTHER_TONE = String(courseTone(OTHER.id));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  serveFrame({
    courses: [COURSE, OTHER],
    calendar: [
      { ...TASK_ITEM, date: TODAY, due_at: `${TODAY}T23:59:00` },
      { ...EXAM_ITEM, date: TODAY },
    ],
  });
});

afterEach(() => vi.useRealTimers());

/**
 * Find the colour dot inside an element.
 *
 * @param element The row or button.
 * @returns The dot's tone, or undefined without a dot.
 */
function dotTone(element: HTMLElement) {
  return element.querySelector(".kh-course-dot")?.getAttribute(TONE_ATTRIBUTE);
}

describe("Course colour identity", () => {
  it("gives each course card its own tone, with the code as plain ink text and no dot or pill", async () => {
    renderRoute(ROUTES.home);
    const grid = await screen.findByRole("region", { name: "הקורסים שלי" });
    const first = within(grid).getByRole("link", { name: new RegExp(COURSE.name) });
    const second = within(grid).getByRole("link", { name: new RegExp(OTHER.name) });
    expect(first).toHaveAttribute(TONE_ATTRIBUTE, TONE);
    expect(second).toHaveAttribute(TONE_ATTRIBUTE, OTHER_TONE);
    expect(second.querySelector(".kh-course-dot, .kh-course-pill")).toBeNull();
    expect(within(second).getByText(OTHER.code)).toHaveClass("kh-course-card-code");
    expect(within(grid).getByRole("button", { name: "קורס חדש" })).not.toHaveAttribute(
      TONE_ATTRIBUTE,
    );
  });

  it.each(["המשימות של השבוע", "לוח שנה ומשימות"])(
    "links every row of %s to its course and keeps the exam mark",
    async (name) => {
      renderRoute(ROUTES.home);
      const region = await screen.findByRole("region", { name });
      const task = await within(region).findByRole("link", { name: /EX1: Backend/ });
      const exam = within(region).getByRole("link", { name: /מבחן/ });
      expect(task).toHaveAttribute(TONE_ATTRIBUTE, TONE);
      expect(dotTone(task)).toBe(TONE);
      expect(exam).toHaveAttribute(TONE_ATTRIBUTE, OTHER_TONE);
      expect(exam).toHaveAttribute("data-kind", "exam");
      expect(within(exam).getByText(OTHER.code)).toHaveClass("kh-course-pill");
    },
  );

  it("marks the open course and the other courses in the switcher", async () => {
    renderRoute(ROUTES.course(COURSE.id));
    const nav = await screen.findByRole("navigation", { name: "הקורס" });
    const switcher = within(nav).getByRole("button", { name: /החלפת קורס/ });
    await expect.poll(() => dotTone(switcher)).toBe(TONE);
    await userEvent.click(switcher);
    const item = await screen.findByRole("menuitem", { name: new RegExp(OTHER.name) });
    expect(dotTone(item)).toBe(OTHER_TONE);
  });

  it("carries the tone into the Desk header", async () => {
    renderRoute(ROUTES.course(OTHER.id));
    const title = await screen.findByRole("heading", { level: 1, name: OTHER.name });
    const header = title.closest("header");
    if (!header) throw new Error("expected the Desk title in a header");
    expect(header).toHaveAttribute(TONE_ATTRIBUTE, OTHER_TONE);
    expect(within(header).getByText(OTHER.code)).toHaveClass("kh-course-pill");
  });
});
