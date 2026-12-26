/**
 * The course Desk: exam countdown and the one next step.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Course } from "../src/api/types";
import { STORAGE_KEYS } from "../src/config/storage";
import { TEMPLATE } from "./examFixtures";
import { COURSE, LECTURE, TASK } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

// 2026-12-10 12:00 in Israel (UTC+2 in December).
const NOW = new Date("2026-12-10T10:00:00Z");

/** The exam countdown region. */
const countdown = () => screen.findByRole("region", { name: "ספירה לאחור למבחן" });

/** Serve a course whose only lecture was already opened, so the lecture is not the next step. */
function serveOpenedLecture() {
  localStorage.setItem(STORAGE_KEYS.openedLectures, JSON.stringify([LECTURE.id]));
  serveFrame({ lectures: [LECTURE] });
}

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

  it("isolates the semester and code from the Hebrew around them", async () => {
    serveFrame({ courses: [{ ...COURSE, semester: "2027A", code: "CS-101" }] });
    renderRoute("/courses/1");
    const heading = await screen.findByRole("heading", { level: 1, name: COURSE.name });
    const meta = heading.parentElement?.previousElementSibling as HTMLElement;
    expect(within(meta).getByText("CS-101")).toHaveAttribute("dir", "ltr");
    expect(within(meta).getByText("2027A")).toHaveAttribute("dir", "ltr");
  });

  it("says when there is no exam date", async () => {
    serveFrame();
    renderRoute("/courses/1");
    const region = await countdown();
    expect(within(region).getByText("עוד לא נקבע תאריך מבחן")).toBeInTheDocument();
    expect(within(region).getByRole("button", { name: "הוספת תאריך מבחן" })).toBeInTheDocument();
    expect(region.textContent).not.toMatch(/\d/);
  });

  it("renders the next step with one primary button", async () => {
    serveFrame({ lectures: [LECTURE] });
    const { container } = renderRoute("/courses/1");
    const next = await screen.findByRole("region", { name: "הצעד הבא" });
    const open = await within(next).findByRole("link", { name: "פתיחת ההרצאה" });
    expect(open).toHaveAttribute("href", "/courses/1/lectures/5");
    expect(within(next).getByText(LECTURE.title)).toHaveAttribute("dir", "rtl");
    const primary = container.querySelectorAll('[data-variant="filled"]');
    expect(primary).toHaveLength(1);
    expect(primary[0]).toBe(open);
  });

  it("offers practice as the next step when nothing else is due", async () => {
    serveOpenedLecture();
    server.use(http.get(apiUrl("/courses/1/tasks"), () => HttpResponse.json([])));
    renderRoute("/courses/1");
    const next = await screen.findByRole("region", { name: "הצעד הבא" });
    expect(await within(next).findByRole("link", { name: "התחלת תרגול" })).toHaveAttribute(
      "href",
      "/courses/1/practice",
    );
  });

  it("does not claim a clear schedule when exam week skips a task and an unopened lecture", async () => {
    serveFrame({
      courses: [{ ...COURSE, exam_date: "2026-12-15" }],
      lectures: [LECTURE],
      tasks: [{ ...TASK, due_at: "2026-12-12T23:59:00" }],
    });
    renderRoute("/courses/1");
    const next = await screen.findByRole("region", { name: "הצעד הבא" });
    expect(await within(next).findByText(/המבחן ממש קרוב/)).toBeInTheDocument();
    expect(within(next).queryByText(/אין הגשות קרובות/)).not.toBeInTheDocument();
  });

  it("starts a course without lectures by adding the first one", async () => {
    serveFrame();
    server.use(http.get(apiUrl("/courses/1/tasks"), () => HttpResponse.json([])));
    renderRoute("/courses/1");
    const next = await screen.findByRole("region", { name: "הצעד הבא" });
    expect(await within(next).findByText("מתחילים מהרצאה אחת")).toBeInTheDocument();
    await userEvent.click(within(next).getByRole("button", { name: "הוספת הרצאה" }));
    expect(await screen.findByRole("dialog", { name: "הוספת הרצאה" })).toBeInTheDocument();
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
    expect(await within(next).findByRole("link", { name: "הכנת תבנית המבחן" })).toHaveAttribute(
      "href",
      "/courses/1/exams",
    );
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
    expect(await within(next).findByRole("link", { name: "מעבר למבחנים לדוגמה" })).toHaveAttribute(
      "href",
      "/courses/1/exams",
    );
  });

  it("still shows the next step when the exam template fails to load", async () => {
    serveOpenedLecture();
    server.use(
      http.get(apiUrl("/courses/1/exam-template"), () => HttpResponse.json({}, { status: 500 })),
    );
    renderRoute("/courses/1");
    const next = await screen.findByRole("region", { name: "הצעד הבא" });
    expect(await within(next).findByRole("link", { name: "התחלת תרגול" })).toBeInTheDocument();
  });

  it("keeps the next step while a failed exam template loads again", async () => {
    serveOpenedLecture();
    let requests = 0;
    server.use(
      http.get(apiUrl("/courses/1/exam-template"), async () => {
        requests += 1;
        if (requests > 1) await new Promise(() => {});
        return HttpResponse.json({}, { status: 404 });
      }),
    );
    renderRoute("/courses/1");
    const practice = await screen.findByRole("link", { name: "התחלת תרגול" });
    // Coming back to the browser tab asks again for whatever failed.
    act(() => {
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(requests).toBe(2));
    expect(practice).toBeInTheDocument();
  });

  it("prioritizes an unopened lecture with exam hints during exam week", async () => {
    serveFrame({
      courses: [{ ...COURSE, exam_date: "2026-12-14" }],
      lectures: [
        LECTURE,
        { ...LECTURE, id: 6, title: "הרצאה חדשה בלי רמזים", held_on: "2026-12-09" },
      ],
    });
    server.use(
      http.get(apiUrl("/courses/1/radar"), () =>
        HttpResponse.json({
          hits: [
            {
              id: 1,
              lecture_id: LECTURE.id,
              lecture_title: LECTURE.title,
              segment_index: 0,
              start_sec: 10,
              timestamp: "00:10",
              quote: "יופיע במבחן",
              topic: "HTTP",
              reason: "דגש",
              signal_kind: "explicit_exam",
            },
          ],
          topic_weights: [],
        }),
      ),
    );
    renderRoute("/courses/1");
    const next = await screen.findByRole("region", { name: "הצעד הבא" });
    expect(await within(next).findByText(LECTURE.title)).toBeInTheDocument();
    expect(within(next).getByText("רמז אחד למבחן")).toHaveClass("kh-on-exam");
  });

  it("holds the next step's place in exam week until the mock exams are known", async () => {
    localStorage.setItem(STORAGE_KEYS.openedLectures, JSON.stringify([LECTURE.id]));
    serveFrame({ courses: [{ ...COURSE, exam_date: "2026-12-14" }], lectures: [LECTURE] });
    let fail = () => {};
    const held = new Promise<void>((resolve) => {
      fail = resolve;
    });
    let templateSent = false;
    server.use(
      http.get(apiUrl("/courses/1/exam-template"), () => {
        templateSent = true;
        return HttpResponse.json({ template: TEMPLATE, past_exam_count: 1 });
      }),
      http.get(apiUrl("/courses/1/mock-exams"), async () => {
        await held;
        return HttpResponse.json({}, { status: 404 });
      }),
    );
    renderRoute("/courses/1");
    // The lecture table comes from the same lectures the next step waits for.
    const lectures = await screen.findByRole("region", { name: "הרצאות" });
    await within(lectures).findByRole("table");
    await waitFor(() => expect(templateSent).toBe(true));
    expect(screen.getByRole("status", { name: "בטעינה..." })).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("region", { name: "הצעד הבא" })).not.toBeInTheDocument();

    fail();
    const next = await screen.findByRole("region", { name: "הצעד הבא" });
    expect(within(next).getByRole("link", { name: "התחלת תרגול" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "מעבר למבחנים לדוגמה" })).not.toBeInTheDocument();
  });
});
