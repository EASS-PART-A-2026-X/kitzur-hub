/**
 * Mock exam hub on ExamsPage: confirmed template summary, live SSE generation progress,
 * reconnect on reload, exam list, resume/start/last-result links and delete confirmation.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GenerateMockExamJob, MockExamSummary } from "../src/api/types";
import { FakeEventSource } from "./fakeEventSource";
import {
  generateJob,
  inProgressAttempt,
  MOCK_EXAM_SUMMARY,
  PARTIAL_EXAM_SUMMARY,
  SUBMITTED_ATTEMPT_SUMMARY,
  submittedAttempt,
} from "./mockExamFixtures";
import { serveMockExamHub } from "./msw/mockExams";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

/** Wait for the page to open the one SSE stream. */
async function openStream(): Promise<FakeEventSource> {
  await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
  return FakeEventSource.instances[0];
}

/** Ask to delete an exam through its card's overflow menu. */
async function deleteExam(title: string): Promise<void> {
  await userEvent.click(await screen.findByRole("button", { name: `פעולות על ${title}` }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "מחיקה" }));
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => vi.unstubAllGlobals());

describe("Mock exam hub", () => {
  it("shows confirmed template summary, generate CTA and collapsible editor", async () => {
    serveMockExamHub([]);
    renderRoute("/courses/1/exams");

    const summary = await screen.findByRole("region", { name: "תבנית מאושרת" });
    expect(within(summary).getByText("מאושרת")).toBeInTheDocument();
    expect(within(summary).getByText("180 דק׳")).toBeInTheDocument();
    expect(within(summary).getByText("שתי שאלות")).toBeInTheDocument();
    expect(within(summary).getByText("תקרה 60 נק׳")).toBeInTheDocument();
    expect(within(summary).getByRole("button", { name: "יצירת מבחן לדוגמה" })).toBeEnabled();
    expect(screen.queryByRole("region", { name: "תבנית המבחן" })).toBeNull();

    await userEvent.click(within(summary).getByRole("button", { name: "עריכת התבנית" }));
    expect(await screen.findByRole("region", { name: "תבנית המבחן" })).toBeInTheDocument();
    await userEvent.click(within(summary).getByRole("button", { name: "סגירת העריכה" }));
    expect(screen.queryByRole("region", { name: "תבנית המבחן" })).toBeNull();
  });

  it("streams live SSE question progress, retries and refetches the new exam", async () => {
    const exams: MockExamSummary[] = [];
    const jobs: GenerateMockExamJob[] = [];
    const calls = serveMockExamHub(exams, jobs);
    renderRoute("/courses/1/exams");

    await userEvent.click(await screen.findByRole("button", { name: "יצירת מבחן לדוגמה" }));
    await waitFor(() => expect(calls.generates).toBe(1));

    const stream = await openStream();
    expect(stream.url).toBe("/api/jobs/31/events");
    stream.emit("exam_plan_built", { total_questions: 4, template_id: 10 });
    stream.emit("question_started", {
      index: 1,
      total: 4,
      question_id: "q1",
      topic: "תכנון דינמי",
    });
    stream.emit("question_verified", {
      index: 1,
      total: 4,
      question_id: "q1",
      solver_parts: 2,
      double_solved_parts: 0,
      citations: 1,
    });
    stream.emit("question_started", {
      index: 2,
      total: 4,
      question_id: "q2",
      topic: "KMP String Matching",
    });
    stream.emit("question_retried", {
      index: 2,
      total: 4,
      question_id: "q2",
      retry: 1,
      reason: "tie_broken",
    });

    const progress = await screen.findByTestId("mock-progress");
    expect(within(progress).getByText("שאלה 2 מתוך 4")).toBeInTheDocument();
    const topic = within(progress).getByText("KMP String Matching");
    expect(topic).toHaveAttribute("dir", "ltr");
    expect(within(progress).getByText("אושרו 1")).toBeInTheDocument();
    expect(within(progress).getByText("נכתבו מחדש 1")).toBeInTheDocument();

    exams.push(MOCK_EXAM_SUMMARY);
    jobs[0] = { ...jobs[0], status: "done", finished_at: "2026-12-15T10:05:00Z" };
    stream.emit("mock_exam_saved", {
      mock_exam_id: 50,
      questions_saved: 4,
      questions_total: 4,
      warnings: 0,
    });

    expect(stream.readyState).toBe(FakeEventSource.CLOSED);
    await waitFor(() => expect(screen.queryByTestId("mock-progress")).toBeNull());
    expect(await screen.findByRole("article", { name: "מבחן לדוגמה #1" })).toBeInTheDocument();
  });

  it("reconnects to an active generation after a reload", async () => {
    serveMockExamHub([], [generateJob({ status: "running" })]);
    renderRoute("/courses/1/exams");

    const stream = await openStream();
    stream.emit("question_started", { index: 3, total: 4, question_id: "q3", topic: "גרפים" });
    const progress = await screen.findByTestId("mock-progress");
    expect(within(progress).getByText("שאלה 3 מתוך 4")).toBeInTheDocument();
    expect(within(progress).getByText("גרפים")).toHaveAttribute("dir", "rtl");
  });

  it("shows a busy notice on 409 conflict and an alert when the latest generation failed", async () => {
    const jobs = [generateJob({ status: "failed", finished_at: "2026-12-15T10:02:00Z" })];
    serveMockExamHub([], jobs);
    server.use(
      http.post(apiUrl("/courses/1/mock-exams/generate"), () =>
        HttpResponse.json({ detail: "already running" }, { status: 409 }),
      ),
    );
    renderRoute("/courses/1/exams");

    expect(await screen.findByRole("alert")).toHaveTextContent(/יצירת המבחן נכשלה/);
    jobs[0] = generateJob({ id: 32, status: "running" });
    await userEvent.click(screen.getByRole("button", { name: "יצירת מבחן לדוגמה" }));
    expect(await screen.findByText(/מבחן לדוגמה כבר בכתיבה/)).toBeInTheDocument();
  });

  it("clears the 409 busy notice and loads the new exam when the conflicting job finishes fast", async () => {
    const exams: MockExamSummary[] = [];
    const jobs: GenerateMockExamJob[] = [];
    serveMockExamHub(exams, jobs);
    server.use(
      http.post(apiUrl("/courses/1/mock-exams/generate"), () => {
        // Simulate the other tab's job completing right before /jobs refetches.
        exams.push(MOCK_EXAM_SUMMARY);
        jobs.unshift(generateJob({ id: 35, status: "done", finished_at: "2026-12-15T10:03:00Z" }));
        return HttpResponse.json({ detail: "already running" }, { status: 409 });
      }),
    );
    renderRoute("/courses/1/exams");

    await userEvent.click(await screen.findByRole("button", { name: "יצירת מבחן לדוגמה" }));
    expect(await screen.findByRole("article", { name: "מבחן לדוגמה #1" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/מבחן לדוגמה כבר בכתיבה/)).toBeNull());
  });

  it("shows retry_scheduled and lease_expired after Q1 starts, plus retryNote on attempt > 1", async () => {
    serveMockExamHub([], [generateJob({ status: "running" })]);
    renderRoute("/courses/1/exams");

    const stream = await openStream();
    stream.emit("attempt_started", { attempt: 1 });
    stream.emit("question_started", { index: 1, total: 4, question_id: "q1", topic: "גרפים" });
    stream.emit("retry_scheduled", {
      attempt: 1,
      next_attempt: 2,
      delay_seconds: 5,
      reason: "timeout",
    });

    const progress = await screen.findByTestId("mock-progress");
    expect(within(progress).getByText("שאלה 1 מתוך 4")).toBeInTheDocument();
    expect(within(progress).getByText("תקלה זמנית, ננסה שוב עוד רגע...")).toBeInTheDocument();

    stream.emit("attempt_started", { attempt: 2 });
    expect(await within(progress).findByText("ניסיון 2")).toBeInTheDocument();
    expect(within(progress).getByText("הניסיון הקודם נכשל, מתחילים מחדש.")).toBeInTheDocument();
  });

  it("skips attempts fetch when best_capped_points is null and invalidates attempts on submit", async () => {
    const exams: MockExamSummary[] = [{ ...MOCK_EXAM_SUMMARY, attempt_count: 1 }];
    const attemptsByExam: Record<number, (typeof SUBMITTED_ATTEMPT_SUMMARY)[]> = { 50: [] };
    const calls = serveMockExamHub(exams, [], attemptsByExam);
    const activeAttempt = inProgressAttempt({ id: 99, mock_exam_id: 50 });
    let currentAttempt = activeAttempt;
    server.use(
      http.get(apiUrl("/mock-exam-attempts/99"), () => HttpResponse.json(currentAttempt)),
      http.post(apiUrl("/mock-exam-attempts/99/submit"), () => {
        currentAttempt = submittedAttempt({ id: 99, mock_exam_id: 50 });
        exams[0] = {
          ...exams[0],
          attempt_count: 1,
          best_capped_points: 80,
          active_attempt_id: null,
        };
        attemptsByExam[50] = [{ ...SUBMITTED_ATTEMPT_SUMMARY, id: 99, mock_exam_id: 50 }];
        return HttpResponse.json(currentAttempt);
      }),
    );
    renderRoute("/courses/1/exams");

    const card = await screen.findByRole("article", { name: "מבחן לדוגמה #1" });
    expect(calls.attemptReads).toEqual([]);

    await userEvent.click(within(card).getByRole("link", { name: "התחלת מבחן" }));
    await userEvent.click(await screen.findByRole("button", { name: "התחלת המבחן והפעלת השעון" }));
    await screen.findByRole("timer", { name: "זמן שנותר" });

    await userEvent.click(screen.getByRole("button", { name: "הגשת המבחן" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "הגשה" }));
    await screen.findByTestId("exam-score");

    await userEvent.click(screen.getByRole("link", { name: "חזרה למבחנים" }));
    const updatedCard = await screen.findByRole("article", { name: "מבחן לדוגמה #1" });
    expect(
      await within(updatedCard).findByRole("link", { name: "התוצאה האחרונה" }),
    ).toHaveAttribute("href", "/courses/1/exams/50/attempts/99");
  });

  it("renders exam list, resume/result links, starts an attempt and deletes after confirmation", async () => {
    const exams = [{ ...MOCK_EXAM_SUMMARY }, { ...PARTIAL_EXAM_SUMMARY }];
    const calls = serveMockExamHub(exams, [], { 51: [SUBMITTED_ATTEMPT_SUMMARY] });
    renderRoute("/courses/1/exams");

    const partial = await screen.findByRole("article", { name: "Algorithms Mock #2" });
    expect(within(partial).getByText("Algorithms Mock #2")).toHaveAttribute("dir", "ltr");
    expect(within(partial).getByText("מבחן חלקי: שני שינויים מהתבנית")).toBeInTheDocument();
    expect(within(partial).getByText("שני ניסיונות")).toBeInTheDocument();
    expect(await within(partial).findByText("הציון הכי טוב: 88")).toBeInTheDocument();
    expect(within(partial).getByRole("link", { name: "המשך המבחן" })).toHaveAttribute(
      "href",
      "/courses/1/exams/51/attempts/91",
    );
    expect(await within(partial).findByRole("link", { name: "התוצאה האחרונה" })).toHaveAttribute(
      "href",
      "/courses/1/exams/51/attempts/90",
    );

    const first = screen.getByRole("article", { name: "מבחן לדוגמה #1" });
    expect(within(first).getByText("מבחן לדוגמה #1")).toHaveAttribute("dir", "rtl");
    await deleteExam("מבחן לדוגמה #1");
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    await waitFor(() => expect(calls.deletes).toEqual([50]));
    await waitFor(() =>
      expect(screen.queryByRole("article", { name: "מבחן לדוגמה #1" })).toBeNull(),
    );
  });

  it("shows no best score while the only submitted attempt waits for self-grading", async () => {
    const waiting = { ...SUBMITTED_ATTEMPT_SUMMARY, capped_points: 0, fully_graded: false };
    serveMockExamHub([{ ...PARTIAL_EXAM_SUMMARY, best_capped_points: 0 }], [], { 51: [waiting] });
    renderRoute("/courses/1/exams");
    expect(await screen.findByText("הניסיון האחרון ממתין לסימון עצמי")).toBeInTheDocument();
    expect(screen.queryByText(/הציון הכי טוב/)).toBeNull();
  });

  it("shows a new exam's own cover when it reuses a deleted exam's id", async () => {
    const exams = [{ ...MOCK_EXAM_SUMMARY }];
    serveMockExamHub(exams);
    const { router } = renderRoute("/courses/1/exams/50");
    await screen.findByRole("heading", { level: 1, name: "מבחן לדוגמה #1" });
    await router.navigate("/courses/1/exams");
    await deleteExam("מבחן לדוגמה #1");
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    await waitFor(() => expect(screen.queryByRole("article")).toBeNull());

    exams.push({ ...MOCK_EXAM_SUMMARY, title: "מבחן חדש" });
    await router.navigate("/courses/1/exams/50");
    expect(await screen.findByRole("heading", { level: 1, name: "מבחן חדש" })).toBeInTheDocument();
    expect(screen.queryByText("מבחן לדוגמה #1")).toBeNull();
  });

  it("opens the cover page first and starts the attempt only from the cover button", async () => {
    const calls = serveMockExamHub([{ ...MOCK_EXAM_SUMMARY }]);
    renderRoute("/courses/1/exams");

    const card = await screen.findByRole("article", { name: "מבחן לדוגמה #1" });
    await userEvent.click(within(card).getByRole("link", { name: "התחלת מבחן" }));

    expect(await screen.findByRole("heading", { level: 1, name: "מבחן לדוגמה #1" })).toBeVisible();
    expect(calls.starts).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "התחלת המבחן והפעלת השעון" }));
    await waitFor(() => expect(calls.starts).toEqual([50]));
    expect(await screen.findByRole("timer", { name: "זמן שנותר" })).toBeInTheDocument();
  });
});
