/**
 * The course Desk layout and sections: syllabus button paired with the exam countdown, rectangular
 * quick-action tool tiles, upcoming deadlines (next three, including overdue tasks and exam date),
 * lecture table, and no stat cards or calendar rail.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ROUTES } from "../src/config/constants";
import { COURSE_ZOOM_IMPORT } from "../src/config/zoomHandoff";
import { upcomingDeadlines } from "../src/lib/desk";
import { COURSE, LECTURE, TASK } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { server } from "./msw/server";
import { renderRoute } from "./render";

// 2026-12-10 12:00 in Israel (UTC+2 in December).
const NOW = new Date("2026-12-10T10:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => vi.useRealTimers());

describe("Course Desk", () => {
  it("shows the rectangular course tools hub and omits legacy stat cards and calendar rail", async () => {
    serveFrame({ lectures: [LECTURE], tasks: [TASK] });
    renderRoute(ROUTES.course(COURSE.id));
    const tools = await screen.findByRole("region", { name: "כלים" });
    expect(within(tools).getByRole("link", { name: /הרצאות/ })).toHaveAttribute(
      "href",
      ROUTES.lectures(COURSE.id),
    );
    expect(within(tools).getByRole("link", { name: /יש לי שאלה/ })).toHaveAttribute(
      "href",
      ROUTES.section(COURSE.id, "ask"),
    );
    expect(within(tools).getByRole("link", { name: /תרגול/ })).toHaveAttribute(
      "href",
      ROUTES.section(COURSE.id, "practice"),
    );
    expect(within(tools).getByRole("link", { name: /הכנה למבחן/ })).toHaveAttribute(
      "href",
      ROUTES.section(COURSE.id, "exams"),
    );
    expect(within(tools).getByRole("link", { name: /המשימות שלי/ })).toHaveAttribute(
      "href",
      ROUTES.section(COURSE.id, "tasks"),
    );
    expect(within(tools).getByRole("link", { name: /חומרי הקורס/ })).toHaveAttribute(
      "href",
      ROUTES.section(COURSE.id, "materials"),
    );
    expect(screen.queryByRole("link", { name: "משימות פתוחות" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "לוח שנה ומשימות" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "הסתרת לוח השנה" })).not.toBeInTheDocument();
  });

  it("orders the Desk as header, next step, tools, next deadlines, lectures", async () => {
    serveFrame({
      courses: [{ ...COURSE, exam_date: "2026-12-22" }],
      lectures: [LECTURE],
      tasks: [{ ...TASK, id: 1, title: "מטלה 1", due_at: "2026-12-15T23:59:00" }],
    });
    renderRoute(ROUTES.course(COURSE.id));
    const heading = await screen.findByRole("heading", { level: 1, name: COURSE.name });
    const next = await screen.findByRole("region", { name: "הצעד הבא" });
    const tools = await screen.findByRole("region", { name: "כלים" });
    const deadlines = await screen.findByRole("region", { name: "מועדים קרובים" });
    const lectures = await screen.findByRole("region", { name: "הרצאות" });

    expect(heading.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(next.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      tools.compareDocumentPosition(deadlines) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      deadlines.compareDocumentPosition(lectures) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("shows the next three deadlines (overdue marked, exam date included), linking to Tasks", async () => {
    serveFrame({
      courses: [{ ...COURSE, exam_date: "2026-12-20" }],
      tasks: [
        { ...TASK, id: 1, title: "הגשה באיחור", due_at: "2026-12-08T23:59:00", status: "todo" },
        { ...TASK, id: 2, title: "הגשה שהושלמה", due_at: "2026-12-11T23:59:00", status: "done" },
        { ...TASK, id: 3, title: "הגשה קרובה", due_at: "2026-12-14T23:59:00", status: "doing" },
        { ...TASK, id: 4, title: "הגשה רחוקה", due_at: "2026-12-28T23:59:00", status: "todo" },
        { ...TASK, id: 5, title: "משימה בלי תאריך", due_at: null, status: "todo" },
      ],
    });
    renderRoute(ROUTES.course(COURSE.id));
    const section = await screen.findByRole("region", { name: "מועדים קרובים" });
    const rows = within(section).getAllByRole("listitem");
    expect(rows).toHaveLength(3);

    // 1. Overdue task, marked as overdue.
    const firstLink = within(rows[0]).getByRole("link");
    expect(firstLink).toHaveAttribute("href", ROUTES.section(COURSE.id, "tasks"));
    expect(within(rows[0]).getByText("הגשה באיחור")).toBeInTheDocument();
    expect(within(rows[0]).getByText("08.12.2026, 23:59")).toHaveClass("kh-num");
    expect(within(rows[0]).getByText("באיחור של יומיים")).toHaveClass("kh-overdue");

    // 2. Upcoming open task.
    expect(within(rows[1]).getByRole("link")).toHaveAttribute(
      "href",
      ROUTES.section(COURSE.id, "tasks"),
    );
    expect(within(rows[1]).getByText("הגשה קרובה")).toBeInTheDocument();
    expect(within(rows[1]).getByText("14.12.2026, 23:59")).toHaveClass("kh-num");
    expect(within(rows[1]).getByText("בעוד 4 ימים")).toBeInTheDocument();

    // 3. Exam date.
    expect(within(rows[2]).getByRole("link")).toHaveAttribute(
      "href",
      ROUTES.section(COURSE.id, "exams"),
    );
    expect(within(rows[2]).getByText("מבחן הקורס")).toBeInTheDocument();
    expect(within(rows[2]).getByText("20.12.2026")).toHaveClass("kh-num");
    expect(within(rows[2]).getByText("בעוד 10 ימים")).toBeInTheDocument();

    // Done, undated, and 4th deadline are omitted.
    expect(within(section).queryByText("הגשה שהושלמה")).not.toBeInTheDocument();
    expect(within(section).queryByText("הגשה רחוקה")).not.toBeInTheDocument();
    expect(within(section).queryByText("משימה בלי תאריך")).not.toBeInTheDocument();
  });

  it("shows no deadlines section when there are no dated open tasks and no upcoming exam", async () => {
    serveFrame({
      courses: [{ ...COURSE, exam_date: null }],
      tasks: [
        { ...TASK, id: 1, due_at: null, status: "todo" },
        { ...TASK, id: 2, due_at: "2026-12-15T23:59:00", status: "done" },
      ],
    });
    renderRoute(ROUTES.course(COURSE.id));
    await screen.findByRole("region", { name: "הצעד הבא" });
    expect(screen.queryByRole("region", { name: "מועדים קרובים" })).not.toBeInTheDocument();
  });

  it("omits a passed exam date from upcoming deadlines", async () => {
    serveFrame({
      courses: [{ ...COURSE, exam_date: "2026-12-09" }],
      tasks: [],
    });
    renderRoute(ROUTES.course(COURSE.id));
    await screen.findByRole("region", { name: "הצעד הבא" });
    expect(screen.queryByRole("region", { name: "מועדים קרובים" })).not.toBeInTheDocument();
  });

  it("shows at most one overdue task first (most recently overdue), then upcoming deadlines", async () => {
    serveFrame({
      courses: [{ ...COURSE, exam_date: "2026-12-20" }],
      tasks: [
        { ...TASK, id: 1, title: "איחור ישן מאוד", due_at: "2026-12-01T23:59:00", status: "todo" },
        { ...TASK, id: 2, title: "איחור ישן", due_at: "2026-12-05T23:59:00", status: "todo" },
        { ...TASK, id: 3, title: "איחור בינוני", due_at: "2026-12-08T23:59:00", status: "todo" },
        { ...TASK, id: 4, title: "איחור אחרון", due_at: "2026-12-09T23:59:00", status: "todo" },
        { ...TASK, id: 5, title: "מטלה קרובה", due_at: "2026-12-14T23:59:00", status: "todo" },
        { ...TASK, id: 6, title: "מטלה רחוקה", due_at: "2026-12-28T23:59:00", status: "todo" },
      ],
    });
    renderRoute(ROUTES.course(COURSE.id));
    const section = await screen.findByRole("region", { name: "מועדים קרובים" });
    const rows = within(section).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText("איחור אחרון")).toBeInTheDocument();
    expect(within(rows[1]).getByText("מטלה קרובה")).toBeInTheDocument();
    expect(within(rows[2]).getByText("מבחן הקורס")).toBeInTheDocument();
  });

  it("fills remaining deadline rows with further overdue tasks when fewer than two are upcoming", () => {
    const overdue = [
      { ...TASK, id: 1, title: "איחור 1", due_at: "2026-12-01T23:59:00", status: "todo" as const },
      { ...TASK, id: 2, title: "איחור 2", due_at: "2026-12-05T23:59:00", status: "todo" as const },
      { ...TASK, id: 3, title: "איחור 3", due_at: "2026-12-08T23:59:00", status: "todo" as const },
      { ...TASK, id: 4, title: "איחור 4", due_at: "2026-12-09T23:59:00", status: "todo" as const },
    ];
    const oneUpcoming = [
      ...overdue,
      {
        ...TASK,
        id: 5,
        title: "מטלה קרובה",
        due_at: "2026-12-14T23:59:00",
        status: "todo" as const,
      },
    ];
    expect(upcomingDeadlines(oneUpcoming, null, NOW).map((item) => item.id)).toEqual([
      "task-4",
      "task-5",
      "task-3",
    ]);
    expect(upcomingDeadlines(overdue, null, NOW).map((item) => item.id)).toEqual([
      "task-4",
      "task-3",
      "task-2",
    ]);
  });

  it("shows plain analyzed state on each Desk lecture row", async () => {
    const analyzed = { ...LECTURE, id: 5, title: "הרצאה מסוכמת", analyzed: true };
    const unanalyzed = { ...LECTURE, id: 6, title: "הרצאה חדשה", analyzed: false };
    serveFrame({ lectures: [analyzed, unanalyzed] });
    renderRoute(ROUTES.course(COURSE.id));
    const table = await within(await screen.findByRole("region", { name: "הרצאות" })).findByRole(
      "table",
    );
    const analyzedRow = within(table).getByRole("row", { name: /הרצאה מסוכמת/ });
    const unanalyzedRow = within(table).getByRole("row", { name: /הרצאה חדשה/ });
    expect(within(analyzedRow).getByText("סוכמה")).toBeInTheDocument();
    expect(within(unanalyzedRow).getByText("טרם סוכמה")).toBeInTheDocument();
  });

  it("lists the lectures in a table with each title as the link that opens it", async () => {
    serveFrame({ lectures: [LECTURE] });
    renderRoute(ROUTES.course(COURSE.id));
    const section = await screen.findByRole("region", { name: "הרצאות" });
    const table = await within(section).findByRole("table");
    expect(within(table).getByRole("columnheader", { name: "נושא" })).toBeInTheDocument();
    const row = within(table).getByRole("row", { name: new RegExp(LECTURE.title) });
    expect(within(row).getByText("01")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: LECTURE.title })).toHaveAttribute(
      "href",
      ROUTES.lecture(COURSE.id, LECTURE.id),
    );
    expect(within(section).getByRole("link", { name: "ייבוא מ-Zoom" })).toHaveAttribute(
      "href",
      COURSE_ZOOM_IMPORT.path(COURSE.id),
    );
  });

  it("says when the course has no lectures and offers to add one", async () => {
    serveFrame();
    renderRoute(ROUTES.course(COURSE.id));
    const section = await screen.findByRole("region", { name: "הרצאות" });
    expect(await within(section).findByText("עוד אין הרצאות בקורס.")).toBeInTheDocument();
    await userEvent.click(within(section).getByRole("button", { name: "הוספת הרצאה" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("keeps the course edit and delete actions behind the settings gear", async () => {
    serveFrame();
    renderRoute(ROUTES.course(COURSE.id));
    const gear = await screen.findByRole("button", { name: `פעולות לקורס ${COURSE.name}` });
    expect(screen.queryByRole("button", { name: "עריכה" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "מחיקה" })).not.toBeInTheDocument();
    await userEvent.click(gear);
    expect(await screen.findByRole("menuitem", { name: "עריכה" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "מחיקה" })).toBeInTheDocument();
  });

  it("keeps all six Desk tool tiles visible with course fallback counts when tasks fail", async () => {
    const courseWithCounts = { ...COURSE, lecture_count: 3, open_task_count: 2 };
    serveFrame({ courses: [courseWithCounts], lectures: [LECTURE] });
    server.use(
      http.get(`/api/courses/${COURSE.id}/tasks`, () => new HttpResponse(null, { status: 500 })),
    );
    renderRoute(ROUTES.course(COURSE.id));
    const tools = await screen.findByRole("region", { name: "כלים" });
    expect(within(tools).getAllByRole("link")).toHaveLength(6);
    expect(within(tools).getByRole("link", { name: /שתי משימות פתוחות/ })).toBeInTheDocument();
  });
});
