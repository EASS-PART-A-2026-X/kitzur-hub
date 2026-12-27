/**
 * Control Center Home dashboard: "What should I do next?" recommendation and "This week's missions"
 * list across courses.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
  it("follows Desk philosophy: imminent task, prep exam, week task, window exam, recent overdue, then course", () => {
    const oldOverdue = calendarItem({
      id: "t-40d",
      date: "2026-10-31",
      due_at: "2026-10-31T20:00:00",
    });
    const recentOverdue = calendarItem({
      id: "t-2d-late",
      date: "2026-12-08",
      due_at: "2026-12-08T20:00:00",
    });
    const imminentTask = calendarItem({
      id: "t-today",
      date: "2026-12-10",
      due_at: "2026-12-10T23:59:00",
    });
    const weekTask = calendarItem({
      id: "t-week",
      date: "2026-12-16",
      due_at: "2026-12-16T20:00:00",
    });
    const prepExam = calendarItem({
      id: "exam-tomorrow",
      kind: CALENDAR_ITEM_KIND.EXAM,
      course_id: SECOND_COURSE.id,
      course_name: SECOND_COURSE.name,
      course_code: SECOND_COURSE.code,
      title: "מבחן",
      date: "2026-12-11",
      due_at: null,
      task_id: null,
      task_kind: null,
      task_status: null,
    });
    const laterExam = calendarItem({
      id: "exam-10d",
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
    });

    // 1. Task due today beats tomorrow's exam and 40-day overdue.
    const step1 = pickHomeNextStep(
      [COURSE, SECOND_COURSE],
      [oldOverdue, weekTask, prepExam, imminentTask],
      2,
      NOW,
    );
    expect(step1).toMatchObject({ kind: HOME_NEXT_KIND.WEEK_TASK, mission: { id: "t-today" } });

    // 2. Exam tomorrow beats homework due in 6 days and recent overdue.
    const step2 = pickHomeNextStep(
      [COURSE, SECOND_COURSE],
      [recentOverdue, weekTask, prepExam],
      2,
      NOW,
    );
    expect(step2).toMatchObject({ kind: HOME_NEXT_KIND.EXAM, mission: { id: "exam-tomorrow" } });

    // 3. Task due in 6 days beats an exam 10 days away.
    const step3 = pickHomeNextStep(
      [COURSE, SECOND_COURSE],
      [recentOverdue, laterExam, weekTask],
      2,
      NOW,
    );
    expect(step3).toMatchObject({ kind: HOME_NEXT_KIND.WEEK_TASK, mission: { id: "t-week" } });

    // 4. Exam 10 days away beats recent overdue.
    const step4 = pickHomeNextStep([COURSE, SECOND_COURSE], [recentOverdue, laterExam], 2, NOW);
    expect(step4).toMatchObject({ kind: HOME_NEXT_KIND.EXAM, mission: { id: "exam-10d" } });

    // 5. Recent overdue (within 7 days) beats course fallback.
    const step5 = pickHomeNextStep([COURSE, SECOND_COURSE], [oldOverdue, recentOverdue], 2, NOW);
    expect(step5).toMatchObject({ kind: HOME_NEXT_KIND.OVERDUE, mission: { id: "t-2d-late" } });

    // 6. Abandoned 40-day overdue task does not block course fallback; remembered flag is accurate.
    expect(pickHomeNextStep([COURSE, SECOND_COURSE], [oldOverdue], 2, NOW)).toEqual({
      kind: HOME_NEXT_KIND.COURSE,
      course: SECOND_COURSE,
      remembered: true,
    });
    expect(pickHomeNextStep([COURSE, SECOND_COURSE], [], null, NOW)).toEqual({
      kind: HOME_NEXT_KIND.COURSE,
      course: COURSE,
      remembered: false,
    });
  });

  it("caps overdue tasks to one lead slot so old overdue work never hides this week's deadlines", () => {
    const overdue = [1, 2, 3, 4, 5, 6].map((n) =>
      calendarItem({
        id: `late-${n}`,
        date: `2026-12-0${n}`,
        due_at: `2026-12-0${n}T12:00:00`,
      }),
    );
    const todayTask = calendarItem({
      id: "today",
      date: "2026-12-10",
      due_at: "2026-12-10T23:59:00",
    });
    const tomorrowExam = calendarItem({
      id: "exam-1",
      kind: CALENDAR_ITEM_KIND.EXAM,
      date: "2026-12-11",
      due_at: null,
      task_status: null,
    });

    const result = weeklyMissions([...overdue, todayTask, tomorrowExam], NOW);
    expect(result.items.map((item) => item.id)).toEqual([
      "late-6",
      "today",
      "exam-1",
      "late-5",
      "late-4",
      "late-3",
    ]);
    expect(result.hidden).toBe(2);
    expect(result.next).toEqual([]);
    // Next step also sees todayTask even with 6+ overdue items.
    expect(
      pickHomeNextStep([COURSE], [...overdue, todayTask, tomorrowExam], null, NOW),
    ).toMatchObject({ kind: HOME_NEXT_KIND.WEEK_TASK, mission: { id: "today" } });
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
    expect(within(next).getByRole("heading", { level: 2, name: "מה עושים עכשיו?" })).toBeVisible();
    expect(await within(next).findByText("הגשת תרגיל 3")).toBeInTheDocument();
    const num = next.querySelector(".kh-num");
    expect(num?.parentElement?.tagName).toBe("SPAN");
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

  it("shows neutral course fallback copy when no course was opened before", async () => {
    serveFrame({ courses: [COURSE], calendar: [] });
    renderRoute(ROUTES.home);
    const next = await screen.findByRole("region", { name: "מה עושים עכשיו?" });
    expect(await within(next).findByText("כניסה ללוח הקורס.")).toBeInTheDocument();
  });

  it("keeps the calendar live region element mounted across day selection", async () => {
    serveFrame({ courses: [COURSE], calendar: [] });
    renderRoute(ROUTES.home);
    const cal = await screen.findByRole("region", { name: "לוח שנה ומשימות" });
    const day15 = await within(cal).findByRole("button", { name: /15 בדצמבר/ });
    const live = cal.querySelector('.kh-cal-agenda[aria-live="polite"]');
    expect(live).not.toBeNull();
    await userEvent.click(day15);
    expect(cal.querySelector('.kh-cal-agenda[aria-live="polite"]')).toBe(live);
  });
});
