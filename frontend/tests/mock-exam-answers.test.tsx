/**
 * Unreadable answers in a running exam: marked when left, all marked after a refused submit, with
 * the first one focused; and each part beside its own data, on the question left open.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import type { GradingProblem, MockExamSubmitBody } from "../src/api/types";
import { EXAM_Q1, EXAM_Q2, inProgressAttempt, MOCK_EXAM_PUBLIC } from "./mockExamFixtures";
import { serveMockExamAttempt } from "./msw/mockExams";
import { renderRoute } from "./render";

const ATTEMPT_ROUTE = "/courses/1/exams/50/attempts/90";
const BAD_NUMBER = /לא הצלחנו לקרוא מספר/;
const FIRST: GradingProblem = {
  code: "number_invalid",
  question_id: 101,
  part_id: "p1",
  message: "bad number",
};
const SECOND: GradingProblem = {
  code: "sequence_unclear",
  question_id: 102,
  part_id: "q2a",
  message: "bad sequence",
};

/** The unreadable answers among those sent. */
function unreadable({ answers }: MockExamSubmitBody): GradingProblem[] {
  return [FIRST, SECOND].filter((problem) =>
    (answers?.[String(problem.question_id)] ?? []).some(
      (answer) => answer.answer_type === "final" && answer.value.startsWith("?"),
    ),
  );
}

/** Serve an attempt whose answers that start with "?" cannot be read. */
function serveStrict() {
  return serveMockExamAttempt(
    inProgressAttempt(),
    () => HttpResponse.json({ detail: FIRST }, { status: 422 }),
    undefined,
    unreadable,
  );
}

/** The final answer field of the open question. */
const answerField = () => screen.findByRole("textbox", { name: "התשובה שלכם" });

afterEach(() => window.localStorage.clear());

describe("Unreadable exam answers", () => {
  it("marks an answer when the student leaves it, and drops the mark on a change", async () => {
    serveStrict();
    renderRoute(ATTEMPT_ROUTE);
    await userEvent.type(await answerField(), "?");
    expect(screen.queryByText(BAD_NUMBER)).toBeNull();
    await userEvent.tab();
    expect(await screen.findByText(BAD_NUMBER)).toBeInTheDocument();
    expect(await answerField()).toBeInvalid();
    expect(
      screen.getByRole("button", { name: "שאלה 1, יש תשובה שלא הצלחנו לקרוא" }),
    ).toHaveAttribute("data-problem");
    await userEvent.type(await answerField(), "1");
    expect(screen.queryByText(BAD_NUMBER)).toBeNull();
  });

  it("marks every bad answer after a refused submit, says so, and focuses the first", async () => {
    serveStrict();
    renderRoute(ATTEMPT_ROUTE);
    await userEvent.type(await answerField(), "?");
    await userEvent.click(screen.getByRole("button", { name: /^שאלה 2/ }));
    await userEvent.type(await answerField(), "?");
    await userEvent.click(screen.getByRole("button", { name: "הגשת המבחן" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "הגשה" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "המבחן לא הוגש: לא הצלחנו לקרוא שתי תשובות, בשאלות 1, 2. תקנו והגישו שוב.",
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("region", { name: "שאלה 1" })).toBeInTheDocument();
    await waitFor(async () => expect(await answerField()).toHaveFocus());

    await userEvent.type(await answerField(), "{Backspace}5");
    expect(screen.getByRole("alert")).toHaveTextContent("תשובה אחת, בשאלה 2");
    await userEvent.click(screen.getByRole("button", { name: /^שאלה 2/ }));
    expect(await answerField()).toBeInvalid();
  });
});

describe("Exam question layout", () => {
  it("puts each part's own data beside it", async () => {
    const table = EXAM_Q1.stimuli[0];
    const other = { ...table, id: "s2", title: "טבלה שנייה" };
    const [p1, p2] = EXAM_Q1.parts;
    const question = {
      ...EXAM_Q1,
      stimuli: [table, other],
      parts: [
        { ...p1, stimulus_refs: ["s1"] },
        { ...p2, stimulus_refs: ["s2"] },
      ],
    };
    serveMockExamAttempt(
      inProgressAttempt({ exam: { ...MOCK_EXAM_PUBLIC, questions: [question] } }),
    );
    renderRoute(ATTEMPT_ROUTE);
    const second = await screen.findByRole("region", { name: "סעיף ב" });
    const row = second.closest<HTMLElement>(".kh-exam-part-row");
    if (!row) throw new Error("The part has no row of its own.");
    expect(within(row).getByText("טבלה שנייה")).toBeInTheDocument();
    expect(within(row).queryByText("טבלת פריטים")).toBeNull();
  });

  it("returns to the question that was open before a reload", async () => {
    serveMockExamAttempt(inProgressAttempt());
    const first = renderRoute(ATTEMPT_ROUTE);
    await userEvent.click(await screen.findByRole("button", { name: "שאלה 2" }));
    first.unmount();
    renderRoute(ATTEMPT_ROUTE);
    expect(await screen.findByRole("region", { name: "שאלה 2" })).toBeInTheDocument();
    expect(screen.getByText(EXAM_Q2.prompt)).toBeInTheDocument();
  });
});
