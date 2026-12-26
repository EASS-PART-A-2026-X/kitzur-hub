/**
 * The session's bottom bar and keys never skip a step: a double click or a held key stays on the
 * result, Enter works from the answer box and the lecture tab, and Next keeps ticked items.
 */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import type { AttemptResult, PracticeQuestion } from "../src/api/types";
import { LECTURE, LECTURE_DETAIL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { clickBar, startSession } from "./practiceActions";
import { CHOICE_Q, NUMBER_Q, RUBRIC_Q } from "./practiceFixtures";
import { renderRoute } from "./render";

const SIX_OPTIONS_Q: PracticeQuestion = {
  ...CHOICE_Q,
  id: 24,
  prompt: "שש אפשרויות",
  parts: [{ ...CHOICE_Q.parts[0], options: ["a", "b", "c", "d", "e", "f"] }],
};
const ITEM = { id: "1", text: "התשובה תואמת", points: 1 };

/**
 * The server's result for any of the questions here.
 *
 * @param question The question.
 * @param ticked The saved rubric ticks, or null before they are saved.
 * @returns The graded attempt.
 */
function grade(question: PracticeQuestion, ticked: string[] | null): AttemptResult {
  const correct = Boolean(ticked?.length);
  return {
    id: question.id,
    question_id: question.id,
    correct,
    earned_points: correct ? 1 : 0,
    max_points: 1,
    part_results: question.parts.map((part) => ({
      part_id: part.id,
      answer_type: part.answer_type ?? "choice",
      answered: part.answer_type !== "rubric" || ticked !== null,
      counted: true,
      correct,
      earned: correct ? 1 : 0,
      points: 1,
      ...(part.answer_type === "rubric"
        ? { model_solution: "PARD", rubric: [ITEM], ticked: ticked ?? [] }
        : {}),
    })),
  };
}

/**
 * Serve a round and record what is sent for it.
 *
 * @param questions The round's questions.
 * @returns The method and body of every write, in order.
 */
function serveRound(questions: PracticeQuestion[]) {
  const sent: { method: string; body: unknown }[] = [];
  /** The question with an id. @param id The id from the URL. */
  const find = (id: unknown) => questions.find((q) => q.id === Number(id)) ?? questions[0];
  serveFrame({ lectures: [LECTURE] });
  server.use(
    http.get(apiUrl("/lectures/5"), () => HttpResponse.json(LECTURE_DETAIL)),
    http.get(apiUrl("/jobs"), () => HttpResponse.json([])),
    http.get(apiUrl("/courses/1/practice/summary"), () =>
      HttpResponse.json({
        questions: questions.length,
        attempted_questions: 0,
        attempts: 0,
        correct_attempts: 0,
        accuracy: null,
      }),
    ),
    http.get(apiUrl("/courses/1/practice"), () => HttpResponse.json(questions)),
    http.post(apiUrl("/questions/:id/attempts"), async ({ params, request }) => {
      sent.push({ method: request.method, body: await request.json() });
      return HttpResponse.json(grade(find(params.id), null), { status: 201 });
    }),
    http.patch(apiUrl("/attempts/:id/rubric"), async ({ params, request }) => {
      const body = (await request.json()) as { rubric: { ticked: string[] }[] };
      sent.push({ method: request.method, body });
      return HttpResponse.json(grade(find(params.id), body.rubric[0].ticked));
    }),
  );
  return sent;
}

describe("staying on the result", () => {
  it("ignores the second click of a double click on Check", async () => {
    serveRound([CHOICE_Q, NUMBER_Q]);
    await startSession();
    await userEvent.click(await screen.findByRole("button", { name: "204" }));
    await clickBar("בדיקה");
    fireEvent.click(await screen.findByRole("button", { name: "השאלה הבאה" }));
    expect(screen.getByText(CHOICE_Q.prompt)).toBeInTheDocument();
    await clickBar("השאלה הבאה");
    expect(await screen.findByText("שאלה 2 מתוך 2")).toBeInTheDocument();
  });

  it("runs one step for a held Enter", async () => {
    const sent = serveRound([RUBRIC_Q, CHOICE_Q]);
    await startSession();
    await screen.findByText(RUBRIC_Q.prompt);
    fireEvent.keyDown(window, { key: "Enter" });
    await screen.findByRole("button", { name: "שמירת הסימון" });
    fireEvent.keyDown(window, { key: "Enter", repeat: true });
    // A repeat that got through would save no ticks first.
    await userEvent.click(screen.getByRole("checkbox", { name: /התשובה תואמת/ }));
    fireEvent.keyDown(window, { key: "Enter" });
    expect(await screen.findByText("קיבלתם 1 מתוך 1 נקודות.")).toBeInTheDocument();
    expect(sent.map(({ method }) => method)).toEqual(["POST", "PATCH"]);
  });
});

describe("Enter and number keys", () => {
  it("checks from the answer box", async () => {
    const sent = serveRound([NUMBER_Q]);
    await startSession();
    const [box] = await screen.findAllByRole("textbox", { name: "התשובה שלכם" });
    await userEvent.type(box, "42{Enter}");
    await waitFor(() =>
      expect(sent).toEqual([
        {
          method: "POST",
          body: { answers: [{ answer_type: "final", part_id: "1", value: "42" }] },
        },
      ]),
    );
  });

  it("checks after a number key while the lecture's tab still had focus", async () => {
    const sent = serveRound([CHOICE_Q]);
    renderRoute("/courses/1/lectures/5");
    await userEvent.click(await screen.findByRole("tab", { name: /^תרגול/ }));
    await screen.findByText(CHOICE_Q.prompt);
    await userEvent.keyboard("3");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(sent).toHaveLength(1));
    // There is no selection screen on this page to return to.
    await clickBar("סיכום");
    expect(await screen.findByRole("button", { name: "תרגול נוסף" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "חזרה לבחירה" })).toBeNull();
  });

  it("reaches every option and says so", async () => {
    serveRound([SIX_OPTIONS_Q]);
    await startSession();
    expect(await screen.findByText("1-6 לבחירה · Enter לבדיקה")).toBeInTheDocument();
    await userEvent.keyboard("6");
    expect(screen.getByRole("button", { name: "f" })).toHaveAttribute("aria-pressed", "true");
  });
});

it("saves ticked rubric items before moving on", async () => {
  const sent = serveRound([RUBRIC_Q]);
  await startSession();
  await screen.findByText(RUBRIC_Q.prompt);
  await clickBar("בדיקה");
  await userEvent.click(await screen.findByRole("checkbox", { name: /התשובה תואמת/ }));
  await clickBar("סיכום");
  expect(await screen.findByText("עניתם נכון על 1 מתוך 1.")).toBeInTheDocument();
  expect(sent[1]).toEqual({
    method: "PATCH",
    body: { rubric: [{ answer_type: "rubric", part_id: "1", ticked: ["1"] }] },
  });
});
