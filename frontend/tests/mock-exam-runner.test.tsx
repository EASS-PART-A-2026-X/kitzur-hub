/**
 * Timed mock exam runner: soft countdown timer (<15m warning and 00:00 non-locking banner),
 * jump pills, rules popover, partial warnings, shared stimuli, choose-k summary, localStorage
 * draft persistence across reloads, 422 inline grading errors and RTL/LTR directionality.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QUERY_RETRY_COUNT, QUERY_STALE_MS } from "../src/config/constants";
import { examDraftKey } from "../src/lib/examDraft";
import { EXAM_Q1, EXAM_Q2, inProgressAttempt, MOCK_EXAM_PUBLIC } from "./mockExamFixtures";
import { serveMockExamAttempt } from "./msw/mockExams";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const ATTEMPT_ROUTE = "/courses/1/exams/50/attempts/90";
/** Longer than TanStack Query waits before any of the app's retries. */
const RETRY_WAIT_MS = 5000;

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
    expect(screen.queryByText(/הזמן נגמר/)).toBeNull();

    act(() => {
      vi.advanceTimersByTime(15 * 60 * 1000);
    });
    expect(timer).toHaveTextContent("0:00");
    expect(screen.getByRole("status")).toHaveTextContent("הזמן נגמר, אפשר עדיין להגיש");
    expect(screen.getByRole("textbox", { name: "התשובה שלכם" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "הגשת המבחן" })).toBeEnabled();
    // Once time reaches 0, the countdown interval stops instead of ticking forever.
    expect(vi.getTimerCount()).toBe(0);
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
    expect(within(warnings).getByText(/סעיף הושמט כי פתרון בדיקה נפרד/)).toBeInTheDocument();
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
    expect(screen.getByText("נתונים משאלה 1")).toBeInTheDocument();
    expect(screen.getByText("עונים על 2 מתוך 3 סעיפים · נענו 0")).toBeInTheDocument();
    expect(
      screen.getByText("סעיף הוכחה או כתיבה: פותרים על דף ובודקים מול הפתרון אחרי ההגשה"),
    ).toBeInTheDocument();

    await userEvent.type(screen.getByRole("textbox", { name: "התשובה שלכם" }), "A, B");
    await userEvent.click(screen.getByRole("button", { name: "לא" }));
    expect(screen.getByText("עונים על 2 מתוך 3 סעיפים · נענו 2")).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "שאלה 2, נענתה" })).toHaveAttribute(
      "data-done",
      "true",
    );

    await userEvent.click(screen.getByRole("button", { name: "הגשת המבחן" }));
    const dialog = await screen.findByRole("dialog");
    const items = within(dialog).getAllByRole("listitem");
    expect(items[0]).toHaveAttribute("data-complete", "false");
    expect(items[0]).toHaveTextContent("שאלה 1: נענו 0 מתוך 2");
    expect(items[1]).toHaveAttribute("data-complete", "true");
    expect(items[1]).toHaveTextContent("שאלה 2: נענו 2 מתוך 2");
  });

  it("starts each question and the results from the top of the page", async () => {
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    serveMockExamAttempt(inProgressAttempt());
    renderRoute(ATTEMPT_ROUTE);
    await screen.findByRole("region", { name: "שאלה 1" });
    scroll.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "השאלה הבאה" }));
    expect(screen.getByRole("region", { name: "שאלה 2" })).toHaveFocus();
    expect(scroll).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "הגשת המבחן" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "הגשה" }));
    await screen.findByTestId("exam-score");
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it("persists draft answers in localStorage across reload and clears them on submit", async () => {
    const calls = serveMockExamAttempt(inProgressAttempt());
    const first = renderRoute(ATTEMPT_ROUTE);

    const input = await screen.findByRole("textbox", { name: "התשובה שלכם" });
    // Opening an untouched exam writes nothing to localStorage.
    expect(window.localStorage.getItem(examDraftKey(90))).toBeNull();
    await userEvent.type(input, "15");
    await userEvent.click(screen.getByRole("button", { name: "O(nW)" }));
    await waitFor(() =>
      expect(window.localStorage.getItem(examDraftKey(90))).toContain('"value":"15"'),
    );

    // Simulate a page reload by unmounting and mounting fresh on the same route.
    first.unmount();
    renderRoute(ATTEMPT_ROUTE);
    expect(await screen.findByRole("textbox", { name: "התשובה שלכם" })).toHaveValue("15");
    expect(screen.getByRole("button", { name: "O(nW)" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(screen.getByRole("button", { name: "הגשת המבחן" }));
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
    expect(await screen.findByRole("textbox", { name: "התשובה שלכם" })).toHaveValue("");
  });

  it("jumps to the failing question and renders 422 GradingErrorCode inline under the part", async () => {
    serveMockExamAttempt(inProgressAttempt(), () =>
      HttpResponse.json(
        {
          detail: {
            code: "number_invalid",
            question_id: 101,
            part_id: "p1",
            message: "bad number",
          },
        },
        { status: 422 },
      ),
    );
    renderRoute(ATTEMPT_ROUTE);

    const input = await screen.findByRole("textbox", { name: "התשובה שלכם" });
    fireEvent.change(input, { target: { value: "not-a-number" } });
    // Jump away to question 2 before submitting so we verify jump-back to question 1.
    await userEvent.click(screen.getByRole("button", { name: "שאלה 2" }));
    expect(screen.getByText("נתונים משאלה 1")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "הגשת המבחן" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "הגשה" }));

    // Question 2 has a part א too, so wait for the message, not for a region with that name.
    const problem = await screen.findByText(/לא הצלחנו לקרוא מספר/);
    expect(screen.getByRole("region", { name: "סעיף א" })).toContainElement(problem);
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
    window.localStorage.clear();
    serveMockExamAttempt(inProgressAttempt());
    renderRoute(ATTEMPT_ROUTE);
    expect(
      await screen.findByRole("heading", { level: 1, name: "מבחן לדוגמה #1" }),
    ).toHaveAttribute("dir", "rtl");
    expect(screen.getByText("תכנון דינמי")).toHaveAttribute("dir", "rtl");
  });

  it("shows full choose_k badge on rubric-heavy questions, leaves paper-only pills undone, and uses question.position", async () => {
    const rubricHeavy = {
      ...EXAM_Q2,
      id: 201,
      position: 3,
      choose_k: 2,
      parts: [
        EXAM_Q2.parts[0],
        { id: "r1", label: "ב", prompt: "הוכחה 1", points: 25, answer_type: "rubric" as const },
        { id: "r2", label: "ג", prompt: "הוכחה 2", points: 25, answer_type: "rubric" as const },
      ],
    };
    const paperOnly = {
      ...EXAM_Q1,
      id: 202,
      position: 5,
      parts: [
        { id: "r3", label: "א", prompt: "הוכחה", points: 50, answer_type: "rubric" as const },
      ],
    };
    serveMockExamAttempt(
      inProgressAttempt({
        exam: { ...MOCK_EXAM_PUBLIC, questions: [rubricHeavy, paperOnly] },
      }),
    );
    renderRoute(ATTEMPT_ROUTE);

    expect(await screen.findByText("עונים על 2 מתוך 3 סעיפים · נענו 0")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "שאלות המבחן" });
    expect(within(nav).getByRole("button", { name: "שאלה 3" })).toHaveTextContent("ש3");
    const paperPill = within(nav).getByRole("button", { name: "שאלה 5" });
    expect(paperPill).toHaveTextContent("ש5");
    expect(paperPill).not.toHaveAttribute("data-done");
  });

  it("renders duplicate exam rules without React duplicate-key warnings", async () => {
    const errors = vi.spyOn(console, "error");
    try {
      serveMockExamAttempt(
        inProgressAttempt({
          exam: { ...MOCK_EXAM_PUBLIC, rules: ["חומר פתוח", "חומר פתוח"] },
        }),
      );
      renderRoute(ATTEMPT_ROUTE);
      await userEvent.click(await screen.findByRole("button", { name: "הנחיות" }));
      expect(await screen.findAllByText("חומר פתוח")).toHaveLength(2);
      const keyWarnings = errors.mock.calls.filter((call) => String(call[0]).includes("key"));
      expect(keyWarnings).toEqual([]);
    } finally {
      errors.mockRestore();
    }
  });

  it("disables Cancel while submitting and clears localStorage on 409 cross-tab conflict", async () => {
    const submitGate: { resolve: (res: Response) => void } = { resolve: () => undefined };
    serveMockExamAttempt(
      inProgressAttempt(),
      () =>
        new Promise<Response>((resolve) => {
          submitGate.resolve = resolve;
        }),
    );
    renderRoute(ATTEMPT_ROUTE);

    const input = await screen.findByRole("textbox", { name: "התשובה שלכם" });
    await userEvent.type(input, "15");
    expect(window.localStorage.getItem(examDraftKey(90))).not.toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "הגשת המבחן" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "הגשה" }));

    const cancel = within(dialog).getByRole("button", { name: "ביטול" });
    await waitFor(() => expect(cancel).toBeDisabled());

    submitGate.resolve(HttpResponse.json({ detail: "already submitted" }, { status: 409 }));
    await waitFor(() => expect(window.localStorage.getItem(examDraftKey(90))).toBeNull());
  });

  it("keeps ExamRunner mounted when a background refetch of the attempt fails", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let failedReads = 0;
    serveMockExamAttempt(inProgressAttempt());
    renderRoute(ATTEMPT_ROUTE);

    await userEvent.click(await screen.findByRole("button", { name: "שאלה 2" }));
    expect(screen.getByText("נתונים משאלה 1")).toBeInTheDocument();

    server.use(
      http.get(apiUrl("/mock-exam-attempts/90"), () => {
        failedReads += 1;
        return HttpResponse.json({ detail: "boom" }, { status: 500 });
      }),
    );
    // Simulate returning to the tab after the data went stale, during a backend outage.
    vi.setSystemTime(Date.now() + QUERY_STALE_MS + 1);
    window.dispatchEvent(new Event("visibilitychange"));
    // The query reports an error only after its last retry fails.
    for (let reads = 1; reads <= QUERY_RETRY_COUNT + 1; reads += 1) {
      await waitFor(() => expect(failedReads).toBe(reads));
      await act(() => vi.advanceTimersByTimeAsync(RETRY_WAIT_MS));
    }

    expect(screen.getByText("נתונים משאלה 1")).toBeInTheDocument();
    expect(screen.getByRole("timer", { name: "זמן שנותר" })).toBeInTheDocument();
  });
});
