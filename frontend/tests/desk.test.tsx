/**
 * The course Desk: exam countdown, the one next step and the schedule.
 */
import { screen, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Course, Task } from "../src/api/types";
import { TEMPLATE } from "./examFixtures";
import { COURSE, LECTURE, TASK } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

// 2026-12-10 12:00 in Israel (UTC+2 in December).
const NOW = new Date("2026-12-10T10:00:00Z");

/** A task fixture due at the given wall-clock time. */
function task(id: number, title: string, dueAt: string, status: Task["status"] = "todo"): Task {
  return { ...TASK, id, title, due_at: dueAt, status };
}

/** The exam countdown region. */
const countdown = () => screen.findByRole("region", { name: "ספירה לאחור למבחן" });

beforeEach(() => {
  // Only Date is faked, so MSW and React keep their real timers.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => vi.useRealTimers());

describe("Desk", () => {
  it("shows days to the exam", async () => {
    const course: Course = { ...COURSE, exam_date: "2026-12-22" };
    serveFrame({ courses: [course] });
    renderRoute("/courses/1");
    const region = await countdown();
    const days = within(region).getByText("12");
    expect(days).toHaveClass("kh-num");
    expect(within(region).getByText("22.12.2026")).toHaveClass("kh-num");
  });

  it("says the exam is today", async () => {
    serveFrame({ courses: [{ ...COURSE, exam_date: "2026-12-10" }] });
    renderRoute("/courses/1");
    const region = await countdown();
    expect(within(region).getByText("המבחן היום")).toBeInTheDocument();
    expect(within(region).queryByText("0")).not.toBeInTheDocument();
  });

  it("says the exam has passed", async () => {
    serveFrame({ courses: [{ ...COURSE, exam_date: "2026-12-09" }] });
    renderRoute("/courses/1");
    const region = await countdown();
    expect(within(region).getByText("המבחן כבר עבר")).toBeInTheDocument();
    expect(within(region).getByText("09.12.2026")).toBeInTheDocument();
  });

  it("keeps undated tasks after dated ones in the schedule", async () => {
    serveFrame({
      tasks: [
        { ...TASK, id: 1, title: "No date A", due_at: null },
        task(2, "Dated", "2026-12-19T23:59:00"),
        { ...TASK, id: 3, title: "No date B", due_at: null },
      ],
    });
    renderRoute("/courses/1");
    const schedule = await screen.findByRole("region", { name: "לוח הזמנים" });
    const rows = (await within(schedule).findAllByRole("row")).slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell")[1].textContent)).toEqual([
      "Dated",
      "No date A",
      "No date B",
    ]);
  });

  it("isolates the semester and code from the Hebrew around them", async () => {
    serveFrame({ courses: [{ ...COURSE, semester: "2027A", code: "CS-101" }] });
    renderRoute("/courses/1");
    const heading = await screen.findByRole("heading", { level: 1, name: COURSE.name });
    const meta = heading.previousElementSibling as HTMLElement;
    expect(within(meta).getByText("CS-101")).toHaveAttribute("dir", "ltr");
    expect(within(meta).getByText("2027A")).toHaveAttribute("dir", "ltr");
  });

  it("says when there is no exam date", async () => {
    serveFrame();
    renderRoute("/courses/1");
    const region = await countdown();
    expect(within(region).getByText("עוד אין תאריך מבחן")).toBeInTheDocument();
    expect(within(region).getByRole("button", { name: "הוספת תאריך מבחן" })).toBeInTheDocument();
    expect(region.textContent).not.toMatch(/\d/);
  });

  it("renders the next step with one primary button", async () => {
    serveFrame({ lectures: [LECTURE] });
    const { container } = renderRoute("/courses/1");
    const next = await screen.findByRole("region", { name: "הצעד הבא" });
    const open = await within(next).findByRole("link", { name: "לפתיחת ההרצאה" });
    expect(open).toHaveAttribute("href", "/courses/1/lectures/5");
    expect(within(next).getByText(LECTURE.title)).toHaveAttribute("dir", "rtl");
    const primary = container.querySelectorAll('[data-variant="filled"]');
    expect(primary).toHaveLength(1);
    expect(primary[0]).toBe(open);
  });

  it("lists open tasks by due date in the schedule table", async () => {
    serveFrame({
      tasks: [
        task(1, "Later", "2026-12-19T23:59:00"),
        task(2, "Done already", "2026-12-11T23:59:00", "done"),
        task(3, "Overdue", "2026-12-08T23:59:00"),
        task(4, "Soon", "2026-12-14T23:59:00", "doing"),
      ],
    });
    renderRoute("/courses/1");
    const schedule = await screen.findByRole("region", { name: "לוח הזמנים" });
    const rows = (await within(schedule).findAllByRole("row")).slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell")[1].textContent)).toEqual([
      "Overdue",
      "Soon",
      "Later",
    ]);
    expect(within(rows[0]).getByText("08.12")).toHaveClass("kh-overdue");
    expect(within(rows[1]).getByText("בעוד 4 ימים")).toBeInTheDocument();
    expect(within(rows[1]).getByText("בעבודה")).toBeInTheDocument();
  });

  it("offers practice as the next step when nothing else is due", async () => {
    serveFrame();
    server.use(http.get(apiUrl("/courses/1/tasks"), () => HttpResponse.json([])));
    renderRoute("/courses/1");
    const next = await screen.findByRole("region", { name: "הצעד הבא" });
    expect(await within(next).findByRole("link", { name: "לתרגול" })).toHaveAttribute(
      "href",
      "/courses/1/practice",
    );
  });

  it("sends a course with past exams to confirm its exam template", async () => {
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/exam-template"), () =>
        HttpResponse.json({ template: null, past_exam_count: 2 }),
      ),
    );
    renderRoute("/courses/1");
    const next = await screen.findByRole("region", { name: "הצעד הבא" });
    expect(
      await within(next).findByRole("link", { name: "חלץ או אשר תבנית מבחן" }),
    ).toHaveAttribute("href", "/courses/1/exams");
  });

  it("sends a course with a confirmed template to the mock exams", async () => {
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/exam-template"), () =>
        HttpResponse.json({ template: TEMPLATE, past_exam_count: 1 }),
      ),
    );
    renderRoute("/courses/1");
    const next = await screen.findByRole("region", { name: "הצעד הבא" });
    expect(await within(next).findByRole("link", { name: "המשך למבחנים לדוגמה" })).toHaveAttribute(
      "href",
      "/courses/1/exams",
    );
  });

  it("still shows the next step when the exam template fails to load", async () => {
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/exam-template"), () => HttpResponse.json({}, { status: 500 })),
    );
    renderRoute("/courses/1");
    const next = await screen.findByRole("region", { name: "הצעד הבא" });
    expect(await within(next).findByRole("link", { name: "לתרגול" })).toBeInTheDocument();
  });
});
