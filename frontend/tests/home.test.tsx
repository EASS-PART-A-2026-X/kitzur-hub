/**
 * The Control Center on "/": course cards, the side column and the calendar of every course.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Course } from "../src/api/types";
import { ROUTES } from "../src/config/constants";
import { EXAM_ITEM, TASK_ITEM } from "./calendarFixtures";
import { COURSE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { renderRoute } from "./render";

// 2026-12-10 12:00 in Israel (UTC+2 in December).
const NOW = new Date("2026-12-10T10:00:00Z");
const OTHER: Course = {
  ...COURSE,
  id: 2,
  name: "אלגוריתמים 1",
  code: "ALG1",
  exam_date: "2026-12-12",
  lecture_count: 1,
  open_task_count: 0,
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => vi.useRealTimers());

describe("Control Center", () => {
  it("stays on / and shows every course as a card with its facts", async () => {
    serveFrame({ courses: [COURSE, OTHER] });
    const { router } = renderRoute("/");
    expect(await screen.findByRole("heading", { level: 1, name: "הקורסים שלי" })).toBeVisible();
    expect(screen.queryByRole("heading", { level: 2, name: "הקורסים שלי" })).toBeNull();
    const grid = await screen.findByRole("region", { name: "הקורסים שלי" });
    const first = within(grid).getByRole("link", { name: new RegExp(COURSE.name) });
    expect(first).toHaveAttribute("href", ROUTES.course(COURSE.id));
    expect(within(first).getByText("שתי הרצאות")).toBeInTheDocument();
    expect(within(first).getByText("משימה פתוחה אחת")).toBeInTheDocument();
    const second = within(grid).getByRole("link", { name: new RegExp(OTHER.name) });
    expect(second.querySelector("[data-soon]")).toHaveTextContent("2 ימים למבחן");
    expect(within(grid).getByRole("button", { name: "קורס חדש" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(ROUTES.home);
  });

  it("opens the new course form from the grid", async () => {
    serveFrame();
    renderRoute("/");
    await userEvent.click(await screen.findByRole("button", { name: "קורס חדש" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("has a side column with home links, the switcher and the shared footer", async () => {
    serveFrame({ courses: [COURSE, OTHER] });
    renderRoute("/");
    const nav = await screen.findByRole("navigation", { name: "ניווט ראשי" });
    expect(within(nav).getByRole("link", { name: "הקורסים שלי" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: "ייבוא מ-Zoom" })).toHaveAttribute(
      "href",
      ROUTES.zoomImport,
    );
    expect(within(nav).getByRole("link", { name: "מצב המערכת" })).toBeInTheDocument();
    expect(await within(nav).findByRole("switch", { name: "AI חי" })).toBeInTheDocument();
    await userEvent.click(within(nav).getByRole("button", { name: /החלפת קורס/ }));
    expect(
      await screen.findByRole("menuitem", { name: new RegExp(OTHER.name) }),
    ).toBeInTheDocument();
  });

  it("returns to the Control Center from a course by the logo and by my courses", async () => {
    serveFrame();
    const { router } = renderRoute("/courses/1");
    const nav = await screen.findByRole("navigation", { name: "הקורס" });
    await userEvent.click(within(nav).getByRole("link", { name: "הקורסים שלי" }));
    expect(router.state.location.pathname).toBe(ROUTES.home);
    await router.navigate(ROUTES.course(COURSE.id));
    await userEvent.click(
      within(await screen.findByRole("navigation", { name: "הקורס" })).getByRole("link", {
        name: "KitzurHub",
      }),
    );
    expect(router.state.location.pathname).toBe(ROUTES.home);
  });

  it("shows every course's items in the calendar, tagged with their course", async () => {
    serveFrame({
      courses: [COURSE, OTHER],
      calendar: [{ ...TASK_ITEM, date: "2026-12-10" }, EXAM_ITEM],
    });
    const { router } = renderRoute("/");
    const region = await screen.findByRole("region", { name: "לוח שנה ומשימות" });
    const item = await within(region).findByRole("link", { name: /EX1: Backend/ });
    expect(within(item).getByText("EASS")).toBeInTheDocument();
    await userEvent.click(within(region).getByRole("button", { name: "החודש הבא" }));
    await userEvent.click(within(region).getByRole("button", { name: /15 בינואר/ }));
    const exam = within(region).getByRole("link", { name: /מבחן/ });
    expect(within(exam).getByText("ALG1")).toBeInTheDocument();
    await userEvent.click(exam);
    expect(router.state.location.pathname).toBe(ROUTES.course(OTHER.id));
  });
});
