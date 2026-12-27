/**
 * After the exam: zero for the open parts nobody solved in one action. Before it ends: the time
 * left on the exam's card. And the exam hints' empty state.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeExamDraft } from "../src/lib/examDraft";
import { examPaperKey, keepPaperMarks } from "../src/lib/examPaper";
import { EMPTY_DRAFT } from "../src/lib/practice";
import { LECTURE } from "./fixtures";
import {
  inProgressAttempt,
  PARTIAL_EXAM_SUMMARY,
  SUBMITTED_ATTEMPT_SUMMARY,
  submittedAttempt,
} from "./mockExamFixtures";
import { serveExams } from "./msw/exams";
import { serveMockExamAttempt, serveMockExamHub } from "./msw/mockExams";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const ATTEMPT_ROUTE = "/courses/1/exams/50/attempts/90";
const SKIP = "0 נקודות לסעיפים שלא פתרתי";
const STARTED_AT = inProgressAttempt().started_at;

/** Serve a submitted attempt whose rubric parts count as graded once their ticks arrive. */
function serveSubmitted() {
  return serveMockExamAttempt(submittedAttempt(), undefined, (body, prev) => ({
    ...prev,
    question_results: prev.question_results.map((question) => ({
      ...question,
      part_results: question.part_results.map((part) =>
        question.question_id === body.question_id &&
        body.rubric.some((answer) => answer.part_id === part.part_id)
          ? { ...part, answered: true }
          : part,
      ),
    })),
  }));
}

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
});

describe("Open parts nobody solved", () => {
  it("get zero and collapse in one action", async () => {
    keepPaperMarks(90, STARTED_AT);
    const calls = serveSubmitted();
    renderRoute(ATTEMPT_ROUTE);
    const question = await screen.findByRole("region", { name: "שאלה 2" });
    expect(question).toHaveAttribute("data-expanded");
    await userEvent.click(screen.getByRole("button", { name: SKIP }));
    await waitFor(() => expect(question).not.toHaveAttribute("data-expanded"));
    expect(calls.rubrics).toEqual([
      { question_id: 102, rubric: [{ answer_type: "rubric", part_id: "q2c", ticked: [] }] },
    ]);
    expect(screen.queryByRole("button", { name: SKIP })).toBeNull();
    expect(window.localStorage.getItem(examPaperKey(90))).toBeNull();
  });

  it("are not offered zero when the student solved them, or when this browser cannot know", async () => {
    writeExamDraft(90, STARTED_AT, { 102: { q2c: { ...EMPTY_DRAFT, paperDone: true } } });
    keepPaperMarks(90, STARTED_AT);
    serveSubmitted();
    const first = renderRoute(ATTEMPT_ROUTE);
    await screen.findByTestId("exam-score");
    expect(screen.queryByRole("button", { name: SKIP })).toBeNull();
    first.unmount();
    window.localStorage.clear();
    renderRoute(ATTEMPT_ROUTE);
    await screen.findByTestId("exam-score");
    expect(screen.queryByRole("button", { name: SKIP })).toBeNull();
  });

  it("are remembered by the submit itself", async () => {
    serveMockExamAttempt(inProgressAttempt());
    renderRoute(ATTEMPT_ROUTE);
    await userEvent.click(await screen.findByRole("button", { name: "הגשת המבחן" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "הגשה" }));
    expect(await screen.findByRole("button", { name: SKIP })).toBeInTheDocument();
  });
});

describe("Exam card of a running attempt", () => {
  it("shows the time left beside the resume button", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-15T12:30:00Z"));
    const running = {
      ...SUBMITTED_ATTEMPT_SUMMARY,
      id: 91,
      status: "in_progress" as const,
      started_at: "2026-12-15T12:00:00Z",
      submitted_at: null,
    };
    serveMockExamHub([{ ...PARTIAL_EXAM_SUMMARY, best_capped_points: null }], [], {
      51: [running],
    });
    renderRoute("/courses/1/exams");
    expect(await screen.findByText(/השעון רץ, נשארו (1:00:00|59:5\d)/)).toBeInTheDocument();
  });
});

describe("Exam hints without a hint", () => {
  it.each([
    [false, /עוד לא סוכמו הרצאות בקורס/],
    [true, /עוד לא נמצאו רמזים למבחן בהרצאות שסוכמו/],
  ])("tells whether a lecture was summarized (%s)", async (analyzed, text) => {
    serveExams({ template: null, past_exam_count: 0 });
    server.use(
      http.get(apiUrl("/courses/1/lectures"), () => HttpResponse.json([{ ...LECTURE, analyzed }])),
    );
    renderRoute("/courses/1/exams");
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});
