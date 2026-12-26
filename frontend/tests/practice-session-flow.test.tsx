/**
 * Practice session flow: fixed bottom action bar, keyboard shortcuts and guards, end screen
 * with missed questions and retry-missed round, readable FinalInput grading, and updated copy.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import type { AttemptResult, PracticeQuestion, PracticeSummary } from "../src/api/types";
import { LECTURE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { clickBar, startSession } from "./practiceActions";
import { CHOICE_Q, NUMBER_Q } from "./practiceFixtures";

const GROUNDED_Q1: PracticeQuestion = {
  ...CHOICE_Q,
  id: 41,
  prompt: "מה זמן הריצה של מיון מיזוג?",
  parts: [
    {
      ...CHOICE_Q.parts[0],
      id: "p41",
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

const GROUNDED_Q2: PracticeQuestion = {
  ...CHOICE_Q,
  id: 42,
  prompt: "מה מבנה הנתונים של BFS?",
  parts: [
    {
      ...CHOICE_Q.parts[0],
      id: "p42",
      options: ["מחסנית", "תור", "ערימה", "טבלה"],
      grounding: {
        lecture_id: 5,
        segment_index: 9,
        timestamp: "11:05",
        quote: "ב-BFS אנחנו עובדים עם תור",
      },
    },
  ],
};

const SEQUENCE_Q: PracticeQuestion = {
  ...NUMBER_Q,
  id: 43,
  prompt: "חשבו את פונקציית התחילית.",
  parts: [
    {
      id: "seq1",
      label: "א",
      points: 1,
      answer_type: "final",
      final_format: "sequence",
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

/**
 * Build a choice attempt result for one of the grounded test questions.
 *
 * @param questionId Question id.
 * @param partId Part id.
 * @param correct Whether the pick was right.
 * @param correctIndex Index of the right option.
 * @returns The graded attempt.
 */
function choiceResult(
  questionId: number,
  partId: string,
  correct: boolean,
  correctIndex = 1,
): AttemptResult {
  return {
    id: questionId * 10,
    question_id: questionId,
    correct,
    earned_points: correct ? 1 : 0,
    max_points: 1,
    part_results: [
      {
        part_id: partId,
        answer_type: "choice",
        answered: true,
        counted: true,
        correct,
        earned: correct ? 1 : 0,
        points: 1,
        correct_index: correctIndex,
      },
    ],
  };
}

/**
 * Serve practice endpoints that respect `question_id` filtering and record requests.
 *
 * @param all All questions the fake backend can serve.
 * @param results Graded results by question id.
 * @returns Captured query URLs and submitted payloads.
 */
function serveSession(all: PracticeQuestion[], results: Record<number, AttemptResult>) {
  const requests: URLSearchParams[] = [];
  const submitted: Array<{ questionId: number; body: unknown }> = [];
  serveFrame({ lectures: [LECTURE] });
  server.use(
    http.get(apiUrl("/courses/1/practice/summary"), () => HttpResponse.json(SUMMARY)),
    http.get(apiUrl("/courses/1/practice"), ({ request }) => {
      const params = new URL(request.url).searchParams;
      requests.push(params);
      const only = params.getAll("question_id");
      const picked = only.length > 0 ? all.filter((q) => only.includes(String(q.id))) : all;
      return HttpResponse.json(picked);
    }),
    http.post(apiUrl("/questions/:id/attempts"), async ({ params, request }) => {
      const id = Number(params.id);
      submitted.push({ questionId: id, body: await request.json() });
      return HttpResponse.json(results[id], { status: 201 });
    }),
  );
  return { requests, submitted };
}

describe("practice action bar and keyboard shortcuts", () => {
  it("puts check then next in one fixed bottom bar with keyboard hints, driven by 1-4 and Enter", async () => {
    const { submitted } = serveSession([GROUNDED_Q1, GROUNDED_Q2], {
      41: choiceResult(41, "p41", true, 1),
      42: choiceResult(42, "p42", true, 1),
    });
    await startSession();
    expect(await screen.findByText(GROUNDED_Q1.prompt)).toBeInTheDocument();

    const bar = screen.getByTestId("practice-action-bar");
    expect(within(bar).getByRole("button", { name: "בדיקה" })).toBeDisabled();
    expect(within(bar).getByText("1-4 לבחירה · Enter לבדיקה")).toBeInTheDocument();
    // Check moved out of the flashcard body into the fixed bottom bar.
    expect(
      within(screen.getByTestId("flashcard-question")).queryByRole("button", { name: "בדיקה" }),
    ).toBeNull();

    fireEvent.keyDown(window, { key: "2" });
    expect(screen.getByRole("button", { name: "O(n log n)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await waitFor(() => expect(within(bar).getByRole("button", { name: "בדיקה" })).toBeEnabled());

    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(submitted[0]).toEqual({
      questionId: 41,
      body: { answers: [{ answer_type: "choice", part_id: "p41", chosen_index: 1 }] },
    });
    expect(await within(bar).findByRole("button", { name: "השאלה הבאה" })).toBeInTheDocument();
    expect(within(bar).getByText("Enter להמשך")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Enter" });
    expect(await screen.findByText(GROUNDED_Q2.prompt)).toBeInTheDocument();
  });

  it("ignores keys inside inputs, with modifier keys, while a dialog is open, or on focused buttons/links", async () => {
    const { submitted } = serveSession([GROUNDED_Q1, NUMBER_Q], {
      41: choiceResult(41, "p41", true, 1),
    });
    await startSession();
    expect(await screen.findByText(GROUNDED_Q1.prompt)).toBeInTheDocument();

    // Modifier keys are ignored.
    for (const modifier of [
      { key: "1", ctrlKey: true },
      { key: "2", metaKey: true },
      { key: "3", altKey: true },
    ]) {
      fireEvent.keyDown(window, modifier);
      expect(screen.queryByRole("button", { pressed: true })).toBeNull();
    }

    // Open dialog blocks 1-4 and Enter.
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);
    fireEvent.keyDown(window, { key: "2" });
    expect(screen.getByRole("button", { name: "O(n log n)" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    dialog.remove();

    // Pick option 2, then focus a button or link so Enter is left to that control.
    fireEvent.keyDown(window, { key: "2" });
    const stopButton = screen.getByRole("button", { name: "סיום עכשיו" });
    stopButton.focus();
    fireEvent.keyDown(stopButton, { key: "Enter" });
    const link = document.createElement("a");
    link.href = "#moment";
    document.body.appendChild(link);
    link.focus();
    fireEvent.keyDown(link, { key: "Enter" });
    link.remove();

    // Focus an input or textarea and confirm 1 and Enter are ignored.
    for (const tag of ["input", "textarea"] as const) {
      const field = document.createElement(tag);
      document.body.appendChild(field);
      field.focus();
      fireEvent.keyDown(field, { key: "1" });
      fireEvent.keyDown(field, { key: "Enter" });
      field.remove();
    }
    expect(screen.getByRole("button", { name: "O(n log n)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Only this check is sent: one let through above would have come first, with option 2.
    fireEvent.keyDown(window, { key: "3" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(await screen.findByRole("button", { name: "השאלה הבאה" })).toBeInTheDocument();
    expect(submitted).toEqual([
      {
        questionId: 41,
        body: { answers: [{ answer_type: "choice", part_id: "p41", chosen_index: 2 }] },
      },
    ]);
  });
});

describe("practice end screen", () => {
  it("shows the score once, lists missed questions with lecture moments, and retries only missed ids", async () => {
    const { requests } = serveSession([GROUNDED_Q1, GROUNDED_Q2], {
      41: choiceResult(41, "p41", false, 1),
      42: choiceResult(42, "p42", true, 1),
    });
    await startSession();

    // Miss question 1.
    expect(await screen.findByText(GROUNDED_Q1.prompt)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "1" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(await screen.findByRole("button", { name: "השאלה הבאה" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Enter" });

    // Answer question 2 correctly.
    expect(await screen.findByText(GROUNDED_Q2.prompt)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "2" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(await screen.findByRole("button", { name: "סיכום" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Enter" });

    // Score appears once (no duplicate points line).
    expect(await screen.findByText("עניתם נכון על 1 מתוך 2.")).toBeInTheDocument();
    expect(screen.queryByText(/סך הכול/)).toBeNull();

    // Only the missed question is listed, with its lecture moment and updated label.
    const missedRegion = screen.getByRole("region", { name: "שאלות שטעיתם בהן" });
    expect(within(missedRegion).getByText(GROUNDED_Q1.prompt)).toBeInTheDocument();
    expect(within(missedRegion).queryByText(GROUNDED_Q2.prompt)).toBeNull();
    const moment = within(missedRegion).getByRole("link", { name: "לקטע בתמלול ב-04:20" });
    expect(moment).toHaveAttribute("href", "/courses/1/lectures/5?seg=4");
    // The round lives only on this page, so the lecture opens beside it.
    expect(moment).toHaveAttribute("target", "_blank");
    expect(within(missedRegion).getByText("מיון מיזוג תמיד לוקח n log n")).toBeInTheDocument();

    // Primary action retries only the missed question id via question_id query.
    const retryButton = screen.getByRole("button", { name: "תרגול מחדש של השאלה שטעיתם בה" });
    expect(retryButton).toHaveAttribute("data-variant", "filled");
    const newRound = screen.getByRole("button", { name: "תרגול נוסף" });
    expect(newRound).toHaveAttribute("data-variant", "default");

    await userEvent.click(retryButton);
    expect(await screen.findByText(GROUNDED_Q1.prompt)).toBeInTheDocument();
    expect(screen.getByText("שאלה 1 מתוך 1")).toBeInTheDocument();
    expect(requests.at(-1)?.getAll("question_id")).toEqual(["41"]);
  });

  it("leads with a new round when there are no misses", async () => {
    serveSession([GROUNDED_Q1], {
      41: choiceResult(41, "p41", true, 1),
    });
    await startSession();

    expect(await screen.findByText(GROUNDED_Q1.prompt)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "2" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(await screen.findByRole("button", { name: "סיכום" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Enter" });

    expect(await screen.findByText("עניתם נכון על 1 מתוך 1.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "שאלות שטעיתם בהן" })).toBeNull();
    expect(screen.queryByRole("button", { name: /תרגול מחדש/ })).toBeNull();
    expect(screen.getByRole("button", { name: "תרגול נוסף" })).toHaveAttribute(
      "data-variant",
      "filled",
    );
  });
});

describe("FinalInput post-grading readability and direction", () => {
  it("shows student and correct answers in normal text, LTR for sequences, and wrong only once", async () => {
    const wrongResult: AttemptResult = {
      id: 99,
      question_id: 43,
      correct: false,
      earned_points: 0,
      max_points: 1,
      part_results: [
        {
          part_id: "seq1",
          answer_type: "final",
          answered: true,
          counted: true,
          correct: false,
          earned: 0,
          points: 1,
          final_key: {
            format: "sequence",
            items: ["0", "1", "2", "3"],
            ordered: true,
            case_sensitive: false,
          },
        },
      ],
    };
    serveSession([SEQUENCE_Q], { 43: wrongResult });
    await startSession();

    await userEvent.type(await screen.findByRole("textbox", { name: "התשובה שלכם" }), "0, 2, 1, 3");
    await clickBar("בדיקה");

    const part = await screen.findByRole("region", { name: "סעיף א" });
    expect(await within(part).findByText(/שלכם:/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "התשובה שלכם" })).toBeNull();
    expect(within(part).getByText("0, 2, 1, 3")).toHaveAttribute("dir", "ltr");
    expect(within(part).getByText("0, 1, 2, 3")).toHaveAttribute("dir", "ltr");
    expect(within(part).getByText(/נכון:/)).toBeInTheDocument();
    // "לא נכון" appears once (in PartOutcome), not twice.
    expect(within(part).getAllByText(/לא נכון/)).toHaveLength(1);
  });

  it("shows the answer once when correct", async () => {
    const rightResult: AttemptResult = {
      id: 100,
      question_id: 43,
      correct: true,
      earned_points: 1,
      max_points: 1,
      part_results: [
        {
          part_id: "seq1",
          answer_type: "final",
          answered: true,
          counted: true,
          correct: true,
          earned: 1,
          points: 1,
          final_key: {
            format: "sequence",
            items: ["0", "1", "2", "3"],
            ordered: true,
            case_sensitive: false,
          },
        },
      ],
    };
    serveSession([SEQUENCE_Q], { 43: rightResult });
    await startSession();

    await userEvent.type(await screen.findByRole("textbox", { name: "התשובה שלכם" }), "0, 1, 2, 3");
    await clickBar("בדיקה");

    const part = await screen.findByRole("region", { name: "סעיף א" });
    expect(await within(part).findByText(/שלכם:/)).toBeInTheDocument();
    expect(within(part).getAllByText("0, 1, 2, 3")).toHaveLength(1);
    expect(within(part).queryByText(/נכון:/)).toBeNull();
  });
});
