/**
 * Control Center Home dashboard: "What should I do next?" recommendation and "This week's missions"
 * list across courses.
 */
import { screen, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CALENDAR_ITEM_KIND, TASK_KIND, TASK_STATUS } from "../src/api/generated";
import type { CalendarItem } from "../src/api/types";
import { ROUTES } from "../src/config/constants";
import { HOME_NEXT_KIND } from "../src/config/home";
import { pickHomeNextStep, weeklyMissions } from "../src/lib/home";
import { COURSE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { server } from "./msw/server";
import { renderRoute } from "./render";

// 2026-12-10 12:00 in Israel (UTC+2 in December).
const NOW = new Date("2026-12-10T10:00:00Z");

const SECOND_COURSE = {
  ...COURSE,
  id: 2,
  name: "אלגוריתמים 1",
  code: "CS-202",
};

/**
 * Build a calendar item fixture for Home dashboard tests.
 *
 * @param overrides Fields that differ from a plain upcoming task.
 * @returns One CalendarItem.
 */
function calendarItem(overrides: Partial<CalendarItem>): CalendarItem {
  return {
    id: "task-1",
    kind: CALENDAR_ITEM_KIND.TASK,
    course_id: COURSE.id,
    course_name: COURSE.name,
    course_code: COURSE.code,
    title: "מטלה 1",
    date: "2026-12-12",
    due_at: "2026-12-12T23:59:00",
    task_id: 1,
    task_kind: TASK_KIND.HW,
    task_status: TASK_STATUS.TODO,
    weight_pct: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => vi.useRealTimers());

describe("Home dashboard logic", () => {
  it("prefers overdue tasks, then this week's tasks, then upcoming exams, then last course", () => {
    const overdue = calendarItem({
      id: "t-old",
      date: "2026-12-09",
      due_at: "2026-12-09T20:00:00",
    });
    const week = calendarItem({ id: "t-week", date: "2026-12-14", due_at: "2026-12-14T20:00:00" });
    const exam = calendarItem({
      id: "exam-2",
      kind: CALENDAR_ITEM_KIND.EXAM,
      course_id: SECOND_COURSE.id,
      course_name: SECOND_COURSE.name,
      course_code: SECOND_COURSE.code,
      title: "מבחן",
      date: "2026-12-18",
      due_at: null,
      task_id: null,
      task_kind: null,
      task_status: null,
    });

    const step1 = pickHomeNextStep([COURSE, SECOND_COURSE], [week, exam, overdue], 2, NOW);
    expect(step1?.kind).toBe(HOME_NEXT_KIND.OVERDUE);

    const step2 = pickHomeNextStep([COURSE, SECOND_COURSE], [week, exam], 2, NOW);
    expect(step2?.kind).toBe(HOME_NEXT_KIND.WEEK_TASK);

    const step3 = pickHomeNextStep([COURSE, SECOND_COURSE], [exam], 2, NOW);
    expect(step3?.kind).toBe(HOME_NEXT_KIND.EXAM);

    const step4 = pickHomeNextStep([COURSE, SECOND_COURSE], [], 2, NOW);
    expect(step4).toEqual({ kind: HOME_NEXT_KIND.COURSE, course: SECOND_COURSE });
  });

  it("filters done tasks and far-future items out of weeklyMissions", () => {
    const items = [
      calendarItem({ id: "done", date: "2026-12-11", task_status: TASK_STATUS.DONE }),
      calendarItem({ id: "far-task", date: "2026-12-25", due_at: "2026-12-25T12:00:00" }),
      calendarItem({
        id: "far-exam",
        kind: CALENDAR_ITEM_KIND.EXAM,
        date: "2027-01-15",
        due_at: null,
        task_status: null,
      }),
      calendarItem({ id: "in-week", date: "2026-12-15", due_at: "2026-12-15T12:00:00" }),
    ];
    const result = weeklyMissions(items, NOW);
    expect(result.items.map((item) => item.id)).toEqual(["in-week"]);
    expect(result.next).toEqual([]);
  });

  it("keeps the nearest deadline day when the week is clear or holds only overdue work", () => {
    const overdue = calendarItem({ id: "late", date: "2026-12-05", due_at: "2026-12-05T12:00:00" });
    const later = [
      calendarItem({ id: "far", date: "2027-02-01", due_at: "2027-02-01T12:00:00" }),
      calendarItem({ id: "next-b", date: "2027-01-02", due_at: "2027-01-02T23:59:00" }),
      calendarItem({ id: "next-a", date: "2027-01-02", due_at: "2027-01-02T12:00:00" }),
    ];
    expect(weeklyMissions(later, NOW).next.map((item) => item.id)).toEqual(["next-a", "next-b"]);
    const withOverdue = weeklyMissions([overdue, ...later], NOW);
    expect(withOverdue.items.map((item) => item.id)).toEqual(["late"]);
    expect(withOverdue.next.map((item) => item.id)).toEqual(["next-a", "next-b"]);
  });

  it("shows a task that comes before the listed exam but after this week", () => {
    const exam = calendarItem({
      id: "exam",
      kind: CALENDAR_ITEM_KIND.EXAM,
      date: "2026-12-22",
      due_at: null,
      task_status: null,
    });
    const task = calendarItem({ id: "task", date: "2026-12-19", due_at: "2026-12-19T12:00:00" });
    const result = weeklyMissions([exam, task], NOW);
    expect(result.items.map((item) => item.id)).toEqual(["exam"]);
    expect(result.next.map((item) => item.id)).toEqual(["task"]);
  });
});

describe("HomePage dashboard UI", () => {
  it("renders 'What should I do next?' and 'This week's missions' with course links", async () => {
    const items = [
      calendarItem({
        id: "t-1",
        title: "הגשת תרגיל 3",
        date: "2026-12-12",
        due_at: "2026-12-12T23:59:00",
      }),
      calendarItem({
        id: "exam-2",
        kind: CALENDAR_ITEM_KIND.EXAM,
        course_id: SECOND_COURSE.id,
        course_name: SECOND_COURSE.name,
        course_code: SECOND_COURSE.code,
        title: "מבחן",
        date: "2026-12-20",
        due_at: null,
        task_id: null,
        task_kind: null,
        task_status: null,
      }),
    ];
    server.use(
      http.get("/api/courses", () => HttpResponse.json([COURSE, SECOND_COURSE])),
      http.get("/api/calendar", () => HttpResponse.json(items)),
      http.get("/api/ai/mode", () =>
        HttpResponse.json({
          mode: "offline",
          can_go_live: false,
          active_model: "test",
          live_model: null,
        }),
      ),
    );

    renderRoute(ROUTES.home);

    const next = await screen.findByRole("region", { name: "מה עושים עכשיו?" });
    expect(await within(next).findByText("הגשת תרגיל 3")).toBeInTheDocument();
    expect(within(next).getByRole("link", { name: "מעבר למשימה" })).toHaveAttribute(
      "href",
      ROUTES.section(COURSE.id, "tasks"),
    );

    const missions = await screen.findByRole("region", { name: "המשימות של השבוע" });
    const links = await within(missions).findAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", ROUTES.section(COURSE.id, "tasks"));
    expect(links[1]).toHaveAttribute("href", ROUTES.section(SECOND_COURSE.id, "exams"));
  });

  it("shows a calm empty message when the week has no upcoming missions", async () => {
    server.use(
      http.get("/api/courses", () => HttpResponse.json([COURSE])),
      http.get("/api/calendar", () => HttpResponse.json([])),
      http.get("/api/ai/mode", () =>
        HttpResponse.json({
          mode: "offline",
          can_go_live: false,
          active_model: "test",
          live_model: null,
        }),
      ),
    );
    renderRoute(ROUTES.home);
    const missions = await screen.findByRole("region", { name: "המשימות של השבוע" });
    expect(await within(missions).findByText(/השבוע פנוי/)).toBeInTheDocument();
  });

  it("lists the next deadline with its hour when it is weeks away", async () => {
    serveFrame({
      calendar: [calendarItem({ title: "EX3", date: "2027-01-02", due_at: "2027-01-02T23:59:00" })],
    });
    renderRoute(ROUTES.home);
    const missions = await screen.findByRole("region", { name: "המשימות של השבוע" });
    expect(await within(missions).findByText(/השבוע פנוי/)).toBeInTheDocument();
    expect(within(missions).getByRole("heading", { name: "המועד הבא" })).toBeInTheDocument();
    const row = within(missions).getByRole("link", { name: /EX3/ });
    expect(row).toHaveTextContent("02.01.2027, 23:59");
    expect(row).toHaveAttribute("href", ROUTES.section(COURSE.id, "tasks"));
  });
});
