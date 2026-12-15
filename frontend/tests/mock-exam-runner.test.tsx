/**
 * Timed mock exam runner: soft countdown timer (<15m warning and 00:00 non-locking banner),
 * jump pills, rules popover, partial warnings, shared stimuli, choose-k summary, localStorage
 * draft persistence across reloads, 422 inline grading errors and RTL/LTR directionality.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { examDraftKey } from "../src/lib/examDraft";
import { EXAM_Q1, EXAM_Q2, inProgressAttempt, MOCK_EXAM_PUBLIC } from "./mockExamFixtures";
import { serveMockExamAttempt } from "./msw/mockExams";
import { renderRoute } from "./render";

const ATTEMPT_ROUTE = "/courses/1/exams/50/attempts/90";

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
});

describe("Mock exam runner", () => {
  it("warns under 15 minutes and shows a non-locking banner at 00:00", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-15T13:14:58Z"));
    serveMockExamAttempt(inProgressAttempt());
    renderRoute(ATTEMPT_ROUTE);

    const timer = await screen.findByRole("timer", { name: "זמן שנותר" });
    expect(timer).toHaveTextContent("15:02");
    expect(timer).not.toHaveClass("kh-runner-timer-warn");

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(timer).toHaveClass("kh-runner-timer-warn");
    expect(screen.queryByText(/הזמן הסתיים/)).toBeNull();

    act(() => {
      vi.advanceTimersByTime(15 * 60 * 1000);
    });
    expect(timer).toHaveTextContent("0:00");
    expect(screen.getByRole("status")).toHaveTextContent("הזמן הסתיים - ניתן להמשיך ולהגיש");
    expect(screen.getByRole("textbox", { name: "התשובה שלך" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "הגש מבחן" })).toBeEnabled();
  });

  it("jumps between questions, shows rules, warnings, shared stimuli, choose-k and rubric note", async () => {
    const attempt = inProgressAttempt({
      exam: {
        ...MOCK_EXAM_PUBLIC,
        warnings: [
          {
            code: "part_dropped_double_solve",
            question_id: "q2",
            part_id: "q2d",
            detail: "Dropped part d after mismatch",
          },
        ],
      },
    });
    serveMockExamAttempt(attempt);
    renderRoute(ATTEMPT_ROUTE);

    const warnings = await screen.findByRole("region", { name: "המבחן שונה מהתבנית" });
    expect(within(warnings).getByText(/סעיף הושמט כי פתרון בדיקה עצמאי/)).toBeInTheDocument();
    expect(within(warnings).getByText("Dropped part d after mismatch")).toHaveAttribute(
      "dir",
      "ltr",
    );

    await userEvent.click(screen.getByRole("button", { name: "הנחיות" }));
    expect(await screen.findByText("חומר פתוח")).toHaveAttribute("dir", "rtl");
    expect(screen.getByText("Allowed: basic calculator")).toHaveAttribute("dir", "ltr");

    const nav = screen.getByRole("navigation", { name: "שאלות המבחן" });
    const pill1 = within(nav).getByRole("button", { name: "שאלה 1" });
    const pill2 = within(nav).getByRole("button", { name: "שאלה 2" });
    expect(pill1).toHaveAttribute("aria-current", "step");

    await userEvent.click(pill2);
    expect(pill2).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("משותף משאלה 1")).toBeInTheDocument();
    expect(screen.getByText("ענה על 2 מתוך 3 סעיפים · נענו 0")).toBeInTheDocument();
    expect(
      screen.getByText("סעיף הוכחה/כתיבה - פתור על דף ובדוק מול הפתרון לאחר ההגשה"),
    ).toBeInTheDocument();

    await userEvent.type(screen.getByRole("textbox", { name: "התשובה שלך" }), "A, B");
    await userEvent.click(screen.getByRole("button", { name: "לא" }));
    expect(screen.getByText("ענה על 2 מתוך 3 סעיפים · נענו 2")).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "שאלה 2, נענתה" })).toHaveAttribute(
      "data-done",
      "true",
    );

    await userEvent.click(screen.getByRole("button", { name: "הגש מבחן" }));
    const dialog = await screen.findByRole("dialog");
    const items = within(dialog).getAllByRole("listitem");
    expect(items[0]).toHaveAttribute("data-complete", "false");
    expect(items[0]).toHaveTextContent("שאלה 1: נענו 0 מתוך 2");
    expect(items[1]).toHaveAttribute("data-complete", "true");
    expect(items[1]).toHaveTextContent("שאלה 2: נענו 2 מתוך 2");
  });

  it("persists draft answers in localStorage across reload and clears them on submit", async () => {
    const calls = serveMockExamAttempt(inProgressAttempt());
    const first = renderRoute(ATTEMPT_ROUTE);

    const input = await screen.findByRole("textbox", { name: "התשובה שלך" });
    await userEvent.type(input, "15");
    await userEvent.click(screen.getByRole("button", { name: "O(nW)" }));
    await waitFor(() =>
      expect(window.localStorage.getItem(examDraftKey(90))).toContain('"value":"15"'),
    );

    // Simulate a page reload by unmounting and mounting fresh on the same route.
    first.unmount();
    renderRoute(ATTEMPT_ROUTE);
    expect(await screen.findByRole("textbox", { name: "התשובה שלך" })).toHaveValue("15");
    expect(screen.getByRole("button", { name: "O(nW)" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(screen.getByRole("button", { name: "הגש מבחן" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "הגשה" }));

    await waitFor(() => expect(calls.submits).toHaveLength(1));
    expect(await screen.findByTestId("exam-score")).toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem(examDraftKey(90))).toBeNull());
  });

  it("ignores corrupt localStorage drafts safely", async () => {
    window.localStorage.setItem(examDraftKey(90), "{not valid json");
    serveMockExamAttempt(inProgressAttempt());
    renderRoute(ATTEMPT_ROUTE);
    expect(await screen.findByRole("textbox", { name: "התשובה שלך" })).toHaveValue("");
  });

  it("jumps to the failing question and renders 422 GradingErrorCode inline under the part", async () => {
    serveMockExamAttempt(inProgressAttempt(), () =>
      HttpResponse.json(
        { detail: { code: "number_invalid", part_id: "p1", message: "bad number" } },
        { status: 422 },
      ),
    );
    renderRoute(ATTEMPT_ROUTE);

    const input = await screen.findByRole("textbox", { name: "התשובה שלך" });
    fireEvent.change(input, { target: { value: "not-a-number" } });
    // Jump away to question 2 before submitting so we verify jump-back to question 1.
    await userEvent.click(screen.getByRole("button", { name: "שאלה 2" }));
    expect(screen.getByText("משותף משאלה 1")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "הגש מבחן" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "הגשה" }));

    const partA = await screen.findByRole("region", { name: "סעיף א" });
    expect(within(partA).getByText(/לא הצלחנו לקרוא מספר/)).toBeInTheDocument();
  });

  it("sets dir via dirOf on both RTL and LTR exam titles and topics", async () => {
    const ltrAttempt = inProgressAttempt({
      exam: {
        ...MOCK_EXAM_PUBLIC,
        title: "Algorithms Mock #1",
        questions: [
          { ...EXAM_Q1, topic: "Dynamic Programming" },
          { ...EXAM_Q2, topic: "תכנון דינמי" },
        ],
      },
    });
    serveMockExamAttempt(ltrAttempt);
    const first = renderRoute(ATTEMPT_ROUTE);

    expect(await screen.findByText("Algorithms Mock #1")).toHaveAttribute("dir", "ltr");
    expect(screen.getByText("Dynamic Programming")).toHaveAttribute("dir", "ltr");
    await userEvent.click(screen.getByRole("button", { name: "שאלה 2" }));
    expect(screen.getByText("תכנון דינמי")).toHaveAttribute("dir", "rtl");

    first.unmount();
    serveMockExamAttempt(inProgressAttempt());
    renderRoute(ATTEMPT_ROUTE);
    expect(await screen.findByText("מבחן לדוגמה #1")).toHaveAttribute("dir", "rtl");
    expect(screen.getByText("תכנון דינמי")).toHaveAttribute("dir", "rtl");
  });
});
