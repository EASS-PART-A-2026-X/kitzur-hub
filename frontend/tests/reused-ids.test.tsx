/**
 * The database gives a deleted record's id to the next one, so nothing kept on this device under
 * an old id (exam drafts, cached queries, opened lectures) may show up in the new record.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JOB_EVENT_TYPE, JOB_STATUS } from "../src/api/generated";
import type { Course, Job, Lecture, PracticeSummary } from "../src/api/types";
import { QUERY_STALE_MS } from "../src/config/constants";
import { STORAGE_KEYS } from "../src/config/storage";
import { examDraftKey } from "../src/lib/examDraft";
import { readJson } from "../src/lib/storage";
import { FakeEventSource } from "./fakeEventSource";
import { COURSE, LECTURE, LECTURE_DETAIL } from "./fixtures";
import { ANALYSIS, analyzeJob, emptyAnalysis } from "./lectureAnalysisFixtures";
import { inProgressAttempt, MOCK_EXAM_PUBLIC } from "./mockExamFixtures";
import { serveFrame } from "./msw/frame";
import { serveMockExamAttempt } from "./msw/mockExams";
import { apiUrl, server } from "./msw/server";
import { practiceJob } from "./practiceFixtures";
import { renderRoute } from "./render";

const ATTEMPT_ROUTE = "/courses/1/exams/50/attempts/90";
const LECTURE_ROUTE = "/courses/1/lectures/5";
const NEXT_LECTURE: Lecture = {
  ...LECTURE,
  title: "ההקלטה הנכונה",
  created_at: "2026-12-20T10:00:00Z",
};
/** Totals of a course nobody practiced in yet. */
const NO_PRACTICE: PracticeSummary = {
  questions: 0,
  attempted_questions: 0,
  attempts: 0,
  correct_attempts: 0,
  accuracy: null,
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

/** Confirm the open delete dialog, first typing the course code when the dialog asks for it. */
async function confirmDelete(code?: string) {
  const dialog = await screen.findByRole("dialog");
  if (code) await userEvent.type(within(dialog).getByRole("textbox"), code);
  await userEvent.click(within(dialog).getByRole("button", { name: /מחיקה/ }));
}

describe("Reused ids", () => {
  it("opens a new exam attempt empty when it reuses a deleted attempt's id", async () => {
    serveMockExamAttempt(inProgressAttempt());
    const old = renderRoute(ATTEMPT_ROUTE);
    const box = await screen.findByRole("textbox", { name: "התשובה שלכם" });
    fireEvent.change(box, { target: { value: "old-answer" } });
    expect(window.localStorage.getItem(examDraftKey(90))).toContain("old-answer");
    old.unmount();

    serveMockExamAttempt(
      inProgressAttempt({
        started_at: "2026-12-20T09:00:00Z",
        exam: { ...MOCK_EXAM_PUBLIC, title: "מבחן חדש" },
      }),
    );
    renderRoute(ATTEMPT_ROUTE);

    await screen.findByRole("heading", { name: "מבחן חדש" });
    expect(screen.getByRole("textbox", { name: "התשובה שלכם" })).toHaveValue("");
  });

  it("starts empty when a background read replaces the open attempt with a new one", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    serveMockExamAttempt(inProgressAttempt());
    renderRoute(ATTEMPT_ROUTE);
    const box = await screen.findByRole("textbox", { name: "התשובה שלכם" });
    fireEvent.change(box, { target: { value: "old-answer" } });

    serveMockExamAttempt(inProgressAttempt({ started_at: "2026-12-20T09:00:00Z" }));
    vi.setSystemTime(Date.now() + QUERY_STALE_MS + 1);
    window.dispatchEvent(new Event("visibilitychange"));

    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "התשובה שלכם" })).toHaveValue(""),
    );
  });

  it("shows nothing of a deleted course in a new course with its id", async () => {
    let courses: Course[] = [COURSE];
    let lectures = [LECTURE];
    const afterDelete: string[] = [];
    serveFrame();
    server.use(
      http.get(apiUrl("/courses"), () => HttpResponse.json(courses)),
      http.get(apiUrl("/courses/1"), () =>
        courses.length > 0
          ? HttpResponse.json(courses[0])
          : HttpResponse.json({ detail: "gone" }, { status: 404 }),
      ),
      http.get(apiUrl("/courses/1/lectures"), () => HttpResponse.json(lectures)),
      http.delete(apiUrl("/courses/1"), () => {
        courses = [];
        lectures = [];
        server.events.on("request:start", ({ request }) => {
          if (courses.length === 0) afterDelete.push(new URL(request.url).pathname);
        });
        return new HttpResponse(null, { status: 204 });
      }),
      http.post(apiUrl("/courses"), () => {
        courses = [{ ...COURSE, name: "קורס חדש", lecture_count: 0, open_task_count: 0 }];
        return HttpResponse.json(courses[0], { status: 201 });
      }),
    );
    window.localStorage.setItem(STORAGE_KEYS.openedLectures, `[${LECTURE.id},77]`);
    const { router } = renderRoute("/courses/1");
    await screen.findAllByText(LECTURE.title);

    await userEvent.click(await screen.findByRole("button", { name: /פעולות לקורס|הגדרות/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "מחיקה" }));
    await confirmDelete(COURSE.code);
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    await userEvent.click((await screen.findAllByRole("button", { name: /קורס חדש/ }))[0]);
    const dialog = await screen.findByRole("dialog");
    for (const field of within(dialog).getAllByRole("textbox")) {
      await userEvent.type(field, "אבג");
    }
    await userEvent.click(within(dialog).getByRole("button", { name: /יצירה/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/courses/1"));

    await screen.findByRole("heading", { level: 1, name: "קורס חדש" });
    expect(screen.queryAllByText(LECTURE.title)).toHaveLength(0);
    expect(readJson(STORAGE_KEYS.openedLectures, null)).toEqual([77]);
    // The Desk still on screen never asks for the deleted course's data again.
    expect(new Set(afterDelete)).toEqual(new Set(["/api/courses"]));
  });

  it("shows nothing of a deleted lecture in a new lecture with its id", async () => {
    let lectures: Lecture[] = [LECTURE];
    let analysis = ANALYSIS;
    let jobs: Job[] = [];
    let jobReads = 0;
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/lectures"), () => HttpResponse.json(lectures)),
      http.get(apiUrl("/lectures/5"), () =>
        lectures.length > 0
          ? HttpResponse.json({ ...LECTURE_DETAIL, ...lectures[0] })
          : HttpResponse.json({ detail: "gone" }, { status: 404 }),
      ),
      http.get(apiUrl("/lectures/5/analysis"), () =>
        lectures.length > 0
          ? HttpResponse.json(analysis)
          : HttpResponse.json({ detail: "gone" }, { status: 404 }),
      ),
      http.get(apiUrl("/jobs"), () => {
        jobReads += 1;
        return HttpResponse.json(jobs);
      }),
      http.delete(apiUrl("/lectures/5"), () => {
        lectures = [];
        // The server ends a deleted lecture's running analysis as failed.
        jobs = [analyzeJob({ status: "failed", error: "Lecture 5 no longer exists" })];
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderRoute(LECTURE_ROUTE);
    const [section] = ANALYSIS.summary?.sections ?? [];
    expect(await screen.findAllByText(section.title)).not.toHaveLength(0);
    await waitFor(() => expect(readJson(STORAGE_KEYS.openedLectures, null)).toEqual([5]));

    await userEvent.click(await screen.findByRole("button", { name: /פעולות להרצאה/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "מחיקה" }));
    await confirmDelete();
    await waitFor(() => expect(router.state.location.pathname).not.toBe(LECTURE_ROUTE));
    // The route changes before React takes the old page off the screen, which is what drops its data.
    await waitFor(() => expect(screen.queryAllByText(section.title)).toHaveLength(0));
    expect(readJson(STORAGE_KEYS.openedLectures, null)).toEqual([]);

    lectures = [NEXT_LECTURE];
    analysis = emptyAnalysis(5);
    await router.navigate(LECTURE_ROUTE);

    await screen.findByRole("heading", { level: 1, name: NEXT_LECTURE.title });
    expect(screen.queryAllByText(section.title)).toHaveLength(0);
    expect(await screen.findByText("ההרצאה עוד לא סוכמה")).toBeInTheDocument();
    expect(jobReads).toBeGreaterThan(1);
    expect(screen.queryByText("סיכום ההרצאה נכשל. אפשר לנסות שוב.")).toBeNull();
  });

  it.each([
    { name: "of a deleted lecture", lectures: [], failure: false },
    { name: "older than the lecture with its id", lectures: [NEXT_LECTURE], failure: false },
    { name: "of a lecture that still exists", lectures: [LECTURE], failure: true },
  ])("shows a failed generation $name as a failure: $failure", async ({ lectures, failure }) => {
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    let job = practiceJob();
    serveFrame({ lectures });
    server.use(
      http.get(apiUrl("/jobs"), () => HttpResponse.json([job])),
      http.get(apiUrl("/courses/1/practice/summary"), () => HttpResponse.json(NO_PRACTICE)),
    );
    renderRoute("/courses/1/practice");
    await screen.findByTestId("practice-generating");
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));

    job = practiceJob({ status: JOB_STATUS.FAILED });
    FakeEventSource.instances[0].emit(JOB_EVENT_TYPE.FAILED);

    // A course left without lectures says what it needs instead of offering to create practice.
    await screen.findByRole("button", {
      name: lectures.length > 0 ? "יצירת תרגול חדש" : "הוספת הרצאה",
    });
    expect(screen.queryAllByText("יצירת התרגול נכשלה. אפשר לנסות שוב.")).toHaveLength(
      failure ? 1 : 0,
    );
  });
});
