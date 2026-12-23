/**
 * Mixed mouse and keyboard practice flow: click then Enter then Enter, click then "2",
 * unpicked-option Enter, radio/checkbox number keys, post-check Enter owners, and focus
 * moving to the next question instead of falling to document.body.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import type { AttemptResult, PracticeQuestion, PracticeSummary } from "../src/api/types";
import { LECTURE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { CHOICE_Q, RUBRIC_Q } from "./practiceFixtures";
import { renderRoute } from "./render";

const FLASHCARD_1: PracticeQuestion = {
  ...CHOICE_Q,
  id: 61,
  prompt: "מה זמן הריצה של מיון מיזוג?",
  parts: [
    {
      ...CHOICE_Q.parts[0],
      id: "fc1",
      options: ["O(n)", "O(n log n)", "O(n^2)", "O(1)"],
      grounding: {
        lecture_id: 5,
        segment_index: 4,
        timestamp: "04:20",
        quote: "מיון מיזוג תמיד לוקח n log n",
      },
    },
  ],
};

const FLASHCARD_2: PracticeQuestion = {
  ...CHOICE_Q,
  id: 62,
  prompt: "מה מבנה הנתונים של BFS?",
  parts: [
    {
      ...CHOICE_Q.parts[0],
      id: "fc2",
      options: ["מחסנית", "תור", "ערימה", "טבלה"],
    },
  ],
};

const MULTI_PART_Q: PracticeQuestion = {
  ...CHOICE_Q,
  id: 63,
  prompt: "ענו על שני הסעיפים לגבי אלגוריתם Dijkstra.",
  points: 10,
  parts: [
    {
      id: "mp1",
      label: "א",
      prompt: "מה הסיבוכיות עם ערימה בינארית?",
      points: 5,
      answer_type: "choice",
      options: ["O(V^2)", "O((V+E) log V)", "O(VE)"],
    },
    {
      id: "mp2",
      label: "ב",
      prompt: "מה המשקל המינימלי?",
      points: 5,
      answer_type: "final",
      final_format: "number",
    },
  ],
};

const SUMMARY: PracticeSummary = {
  questions: 2,
  attempted_questions: 0,
  attempts: 0,
  correct_attempts: 0,
  accuracy: null,
};

const FLASHCARD_1_RESULT: AttemptResult = {
  id: 610,
  question_id: 61,
  correct: true,
  earned_points: 1,
  max_points: 1,
  part_results: [
    {
      part_id: "fc1",
      answer_type: "choice",
      answered: true,
      counted: true,
      correct: true,
      earned: 1,
      points: 1,
      correct_index: 1,
    },
  ],
};

const MULTI_PART_RESULT: AttemptResult = {
  id: 630,
  question_id: 63,
  correct: true,
  earned_points: 5,
  max_points: 10,
  part_results: [
    {
      part_id: "mp1",
      answer_type: "choice",
      answered: true,
      counted: true,
      correct: true,
      earned: 5,
      points: 5,
      correct_index: 1,
    },
    {
      part_id: "mp2",
      answer_type: "final",
      answered: false,
      counted: true,
      correct: false,
      earned: 0,
      points: 5,
      final_key: { format: "number", value: 4, tolerance: 0 },
    },
  ],
};

const RUBRIC_RESULT: AttemptResult = {
  id: 640,
  question_id: RUBRIC_Q.id,
  correct: true,
  earned_points: 1,
  max_points: 1,
  part_results: [
    {
      part_id: "1",
      answer_type: "rubric",
      answered: true,
      counted: true,
      correct: true,
      earned: 1,
      points: 1,
      model_solution: "Problem, Actions, Result, Desired",
      rubric: [{ id: "1", text: "התשובה תואמת", points: 1 }],
      ticked: ["1"],
    },
  ],
};

/**
 * Serve a practice round and record submitted attempt payloads.
 *
 * @param questions Questions returned by the practice endpoint.
 * @param results Graded results by question id.
 * @returns Recorded attempt submissions.
 */
function serveRound(questions: PracticeQuestion[], results: Record<number, AttemptResult>) {
  const submitted: Array<{ questionId: number; body: unknown }> = [];
  serveFrame({ lectures: [LECTURE] });
  server.use(
    http.get(apiUrl("/courses/1/practice/summary"), () => HttpResponse.json(SUMMARY)),
    http.get(apiUrl("/courses/1/practice"), () => HttpResponse.json(questions)),
    http.post(apiUrl("/questions/:id/attempts"), async ({ params, request }) => {
      const id = Number(params.id);
      submitted.push({ questionId: id, body: await request.json() });
      return HttpResponse.json(results[id], { status: 201 });
    }),
  );
  return submitted;
}

/** Open the practice page and start a session. */
async function startSession() {
  renderRoute("/courses/1/practice");
  await userEvent.click(await screen.findByRole("button", { name: "תרגול שאלות קיימות" }));
  await userEvent.click(screen.getByRole("button", { name: "התחלת תרגול" }));
}

describe("mixed mouse and keyboard practice flow", () => {
  it("flashcard: click option, Enter checks, Enter moves to next question and focuses it", async () => {
    const submitted = serveRound([FLASHCARD_1, FLASHCARD_2], { 61: FLASHCARD_1_RESULT });
    await startSession();
    expect(await screen.findByText(FLASHCARD_1.prompt)).toBeInTheDocument();

    const option = screen.getByRole("button", { name: "O(n log n)" });
    await userEvent.click(option);
    expect(option).toHaveFocus();
    expect(option).toHaveAttribute("aria-pressed", "true");

    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(await screen.findByText("תשובה נכונה!")).toBeInTheDocument();

    await userEvent.keyboard("{Enter}");
    expect(await screen.findByText(FLASHCARD_2.prompt)).toBeInTheDocument();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toContainElement(screen.getByText(FLASHCARD_2.prompt));
  });

  it("multi-part card: click option, Enter checks, Enter moves to next question and focuses it", async () => {
    const submitted = serveRound([MULTI_PART_Q, FLASHCARD_2], { 63: MULTI_PART_RESULT });
    await startSession();
    expect(await screen.findByText(MULTI_PART_Q.prompt)).toBeInTheDocument();

    const option = screen.getByRole("button", { name: "O((V+E) log V)" });
    await userEvent.click(option);
    expect(option).toHaveFocus();
    expect(option).toHaveAttribute("aria-pressed", "true");

    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(await screen.findByText("קיבלתם 5 מתוך 10 נקודות.")).toBeInTheDocument();

    await userEvent.keyboard("{Enter}");
    expect(await screen.findByText(FLASHCARD_2.prompt)).toBeInTheDocument();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toContainElement(screen.getByText(FLASHCARD_2.prompt));
  });

  it("flashcard: click option 1 then press 2 switches to option 2 and Enter checks option 2", async () => {
    const submitted = serveRound([FLASHCARD_1], { 61: FLASHCARD_1_RESULT });
    await startSession();
    expect(await screen.findByText(FLASHCARD_1.prompt)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "O(n)" }));
    await userEvent.keyboard("2");

    expect(screen.getByRole("button", { name: "O(n)" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "O(n log n)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(submitted[0]).toEqual({
      questionId: 61,
      body: { answers: [{ answer_type: "choice", part_id: "fc1", chosen_index: 1 }] },
    });
  });

  it("multi-part card: click option 1 then press 2 switches option in that part, while text input still blocks 2", async () => {
    serveRound([MULTI_PART_Q], { 63: MULTI_PART_RESULT });
    await startSession();
    expect(await screen.findByText(MULTI_PART_Q.prompt)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "O(V^2)" }));
    await userEvent.keyboard("2");

    expect(screen.getByRole("button", { name: "O(V^2)" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "O((V+E) log V)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Typing "1" inside the final text input enters text and does not change the choice part.
    const box = screen.getByRole("textbox", { name: "התשובה שלך" });
    await userEvent.click(box);
    await userEvent.keyboard("1");
    expect(box).toHaveValue("1");
    expect(screen.getByRole("button", { name: "O((V+E) log V)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("Enter on an unpicked focused option picks it without checking; a second Enter checks", async () => {
    const submitted = serveRound([FLASHCARD_1], { 61: FLASHCARD_1_RESULT });
    await startSession();
    expect(await screen.findByText(FLASHCARD_1.prompt)).toBeInTheDocument();

    const second = screen.getByRole("button", { name: "O(n log n)" });
    second.focus();
    await userEvent.keyboard("{Enter}");
    expect(second).toHaveAttribute("aria-pressed", "true");
    expect(submitted).toHaveLength(0);

    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(submitted).toHaveLength(1));
  });

  it("allows keys 1-4 from radio and checkbox inputs while still blocking text inputs", async () => {
    serveRound([FLASHCARD_1], { 61: FLASHCARD_1_RESULT });
    await startSession();
    expect(await screen.findByText(FLASHCARD_1.prompt)).toBeInTheDocument();

    const radio = document.createElement("input");
    radio.type = "radio";
    document.body.appendChild(radio);
    radio.focus();
    fireEvent.keyDown(radio, { key: "2" });
    radio.remove();
    expect(screen.getByRole("button", { name: "O(n log n)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    document.body.appendChild(checkbox);
    checkbox.focus();
    fireEvent.keyDown(checkbox, { key: "3" });
    checkbox.remove();
    expect(screen.getByRole("button", { name: "O(n^2)" })).toHaveAttribute("aria-pressed", "true");

    const text = document.createElement("input");
    text.type = "text";
    document.body.appendChild(text);
    text.focus();
    fireEvent.keyDown(text, { key: "1" });
    text.remove();
    expect(screen.getByRole("button", { name: "O(n^2)" })).toHaveAttribute("aria-pressed", "true");
  });

  it("after Check, focused rewatch link or model solution summary keeps Enter instead of advancing", async () => {
    serveRound([FLASHCARD_1, RUBRIC_Q, FLASHCARD_2], {
      61: FLASHCARD_1_RESULT,
      [RUBRIC_Q.id]: RUBRIC_RESULT,
    });
    await startSession();
    expect(await screen.findByText(FLASHCARD_1.prompt)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "O(n log n)" }));
    await userEvent.keyboard("{Enter}");
    const rewatch = await screen.findByRole("link", { name: "לקטע בתמלול ב-04:20" });
    rewatch.focus();
    fireEvent.keyDown(rewatch, { key: "Enter" });
    expect(screen.getByText(FLASHCARD_1.prompt)).toBeInTheDocument();

    // Advance to the rubric question and verify Enter on model-solution summary does not advance.
    await userEvent.click(screen.getByRole("button", { name: "השאלה הבאה" }));
    expect(await screen.findByText(RUBRIC_Q.prompt)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "בדיקה" }));
    const summary = await screen.findByText("פתרון המודל");
    summary.focus();
    fireEvent.keyDown(summary, { key: "Enter" });
    expect(within(screen.getByRole("main")).getByText(RUBRIC_Q.prompt)).toBeInTheDocument();
  });
});
