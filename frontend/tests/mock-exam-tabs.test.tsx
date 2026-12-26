/**
 * What a running exam survives: a second tab on the same attempt, a browser that refuses to
 * store, a device clock that is wrong, and a grading error on a part id two questions share.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { examDraftKey, readExamDraft, writeExamDraft } from "../src/lib/examDraft";
import {
  EXAM_Q1,
  EXAM_Q2,
  inProgressAttempt,
  MOCK_EXAM_PUBLIC,
  submittedAttempt,
} from "./mockExamFixtures";
import { serveMockExamAttempt } from "./msw/mockExams";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const ATTEMPT_ROUTE = "/courses/1/exams/50/attempts/90";
const KEY = examDraftKey(90);
const ATTEMPT = inProgressAttempt();
const MINUTE_MS = 60_000;

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.localStorage.clear();
});

/** The final answer box of the question on screen. */
const answerBox = () => screen.findByRole("textbox", { name: "התשובה שלכם" });

/**
 * Store question 2's first part the way another tab would.
 *
 * @param value What the other tab typed.
 * @returns The storage event the browser sends to this tab.
 */
function answerInOtherTab(value: string): StorageEvent {
  const oldValue = window.localStorage.getItem(KEY);
  const stored = readExamDraft(90, ATTEMPT.started_at);
  writeExamDraft(90, ATTEMPT.started_at, {
    ...stored,
    102: { q2a: { chosen: null, value, ticked: [] } },
  });
  return new StorageEvent("storage", {
    key: KEY,
    oldValue,
    newValue: window.localStorage.getItem(KEY),
  });
}

/** Confirm the submit dialog. */
async function submitExam() {
  await userEvent.click(screen.getByRole("button", { name: "הגשת המבחן" }));
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "הגשה" }));
}

describe("Two tabs on one attempt", () => {
  it("keeps the other tab's answer when this tab writes before hearing of it", async () => {
    const calls = serveMockExamAttempt(ATTEMPT);
    renderRoute(ATTEMPT_ROUTE);
    const box = await answerBox();
    answerInOtherTab("A, B");
    fireEvent.change(box, { target: { value: "15" } });

    const stored = readExamDraft(90, ATTEMPT.started_at);
    expect(stored["101"].p1.value).toBe("15");
    expect(stored["102"].q2a.value).toBe("A, B");
    await submitExam();
    await waitFor(() => expect(calls.submits).toHaveLength(1));
    expect(Object.keys(calls.submits[0].answers ?? {})).toEqual(["101", "102"]);
  });

  it("shows the other tab's answer and keeps what was typed here", async () => {
    serveMockExamAttempt(ATTEMPT);
    renderRoute(ATTEMPT_ROUTE);
    fireEvent.change(await answerBox(), { target: { value: "15" } });
    const event = answerInOtherTab("A, B");
    act(() => {
      window.dispatchEvent(event);
    });

    expect(await answerBox()).toHaveValue("15");
    await userEvent.click(screen.getByRole("button", { name: "שאלה 2" }));
    expect(await answerBox()).toHaveValue("A, B");
  });

  it("clears the answer the other tab cleared when it was the last one", async () => {
    const answer = { chosen: null, value: "15", ticked: [] };
    writeExamDraft(90, ATTEMPT.started_at, { 101: { p1: answer } });
    const oldValue = window.localStorage.getItem(KEY);
    serveMockExamAttempt(ATTEMPT);
    renderRoute(ATTEMPT_ROUTE);
    expect(await answerBox()).toHaveValue("15");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: KEY, oldValue, newValue: null }));
    });
    expect(await answerBox()).toHaveValue("");
  });

  it("opens the results once the other tab submitted", async () => {
    serveMockExamAttempt(ATTEMPT);
    renderRoute(ATTEMPT_ROUTE);
    fireEvent.change(await answerBox(), { target: { value: "15" } });
    server.use(
      http.get(apiUrl("/mock-exam-attempts/90"), () => HttpResponse.json(submittedAttempt())),
    );
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: null }));
    });
    expect(await screen.findByTestId("exam-score")).toBeInTheDocument();
  });
});

describe("Exam runner safeguards", () => {
  it("warns when the browser does not store the answers, and still submits them all", async () => {
    const calls = serveMockExamAttempt(ATTEMPT);
    renderRoute(ATTEMPT_ROUTE);
    const box = await answerBox();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    fireEvent.change(box, { target: { value: "15" } });
    expect(await screen.findByRole("alert")).toHaveTextContent(/הדפדפן לא מצליח לשמור/);
    expect(screen.queryByText(/הניסיון והתשובות נשמרים/)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "O(nW)" }));
    await submitExam();
    await waitFor(() => expect(calls.submits).toHaveLength(1));
    expect(calls.submits[0].answers?.["101"]).toHaveLength(2);
  });

  it("marks the question the server names when two questions share a part id", async () => {
    const second = { ...EXAM_Q1, id: 102, position: 2 };
    const exam = { ...MOCK_EXAM_PUBLIC, questions: [EXAM_Q1, second] };
    const detail = { code: "number_invalid", question_id: 102, part_id: "p1", message: "bad" };
    serveMockExamAttempt(inProgressAttempt({ exam }), () =>
      HttpResponse.json({ detail }, { status: 422 }),
    );
    renderRoute(ATTEMPT_ROUTE);
    fireEvent.change(await answerBox(), { target: { value: "5" } });
    await userEvent.click(screen.getByRole("button", { name: "שאלה 2" }));
    fireEvent.change(await answerBox(), { target: { value: "abc" } });
    await userEvent.click(screen.getByRole("button", { name: /^שאלה 1/ }));
    await submitExam();

    expect(await screen.findByText(/לא הצלחנו לקרוא מספר/)).toBeInTheDocument();
    expect(await answerBox()).toHaveValue("abc");
  });

  it("tells the student which order a graph traversal expects", async () => {
    const graph = {
      kind: "graph" as const,
      id: "g1",
      title: "גרף",
      directed: false,
      nodes: [],
      edges: [],
    };
    const question = { ...EXAM_Q2, shared_stimuli: [], stimuli: [graph] };
    serveMockExamAttempt(
      inProgressAttempt({ exam: { ...MOCK_EXAM_PUBLIC, questions: [question] } }),
    );
    renderRoute(ATTEMPT_ROUTE);
    expect(await screen.findAllByText(/לפי סדר אלפביתי/)).toHaveLength(1);
  });

  // Last: the server time stays known for the rest of the file.
  it("counts down by the server's clock when the device clock is wrong", async () => {
    const serverTime = Date.parse(ATTEMPT.started_at) + MINUTE_MS;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(serverTime + 10 * MINUTE_MS);
    serveMockExamAttempt(ATTEMPT);
    server.use(
      http.get(apiUrl("/mock-exam-attempts/90"), () =>
        HttpResponse.json(ATTEMPT, { headers: { Date: new Date(serverTime).toUTCString() } }),
      ),
    );
    renderRoute(ATTEMPT_ROUTE);
    expect(await screen.findByRole("timer", { name: "זמן שנותר" })).toHaveTextContent("1:29:00");
  });
});
