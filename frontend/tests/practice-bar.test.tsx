/**
 * The session's bottom bar and keys never skip a step: a double click or a held key stays on the
 * result, Enter works from the answer box and the lecture tab, and Next keeps ticked items.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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
const NINE_OPTIONS_Q: PracticeQuestion = {
  ...CHOICE_Q,
  id: 25,
  prompt: "תשע אפשרויות",
  parts: [{ ...CHOICE_Q.parts[0], options: ["a", "b", "c", "d", "e", "f", "g", "h", "i"] }],
};
const TWO_CHOICES_Q: PracticeQuestion = {
  ...CHOICE_Q,
  id: 26,
  prompt: "שני סעיפי בחירה",
  parts: [
    { ...CHOICE_Q.parts[0], id: "p1", options: ["a1", "a2", "a3"] },
    { ...CHOICE_Q.parts[0], id: "p2", label: "ב", options: ["b1", "b2", "b3", "b4", "b5"] },
  ],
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
  it("goes to the next blank part from an answer box, and checks once all are filled", async () => {
    const sent = serveRound([NUMBER_Q]);
    await startSession();
    const [first, second] = await screen.findAllByRole("textbox", { name: "התשובה שלכם" });
    await userEvent.type(second, "7{Enter}");
    expect(first).toHaveFocus();
    expect(sent).toEqual([]);
    await userEvent.keyboard("42{Enter}");
    await waitFor(() =>
      expect(sent).toEqual([
        {
          method: "POST",
          body: {
            answers: [
              { answer_type: "final", part_id: "1", value: "42" },
              { answer_type: "final", part_id: "2", value: "7" },
            ],
          },
        },
      ]),
    );
  });

  it("goes from an answer box to a choice part without a pick", async () => {
    const mixed = { ...NUMBER_Q, parts: [NUMBER_Q.parts[0], { ...CHOICE_Q.parts[0], id: "2" }] };
    const sent = serveRound([mixed]);
    await startSession();
    await userEvent.type(await screen.findByRole("textbox", { name: "התשובה שלכם" }), "42{Enter}");
    expect(screen.getByRole("button", { name: "200" })).toHaveFocus();
    expect(sent).toEqual([]);
  });

  it("checks from the answer box once enough parts of a choose-k question are answered", async () => {
    const sent = serveRound([{ ...NUMBER_Q, choose_k: 1, choice_mode: "choose_k" }]);
    await startSession();
    const [box] = await screen.findAllByRole("textbox", { name: "התשובה שלכם" });
    await userEvent.type(box, "42{Enter}");
    await waitFor(() => expect(sent).toHaveLength(1));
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

  it("fills the first unanswered choice part when none is focused, as the hint says", async () => {
    const sent = serveRound([TWO_CHOICES_Q]);
    await startSession();
    expect(await screen.findByText("1-3 לבחירה · Enter לבדיקה")).toBeInTheDocument();
    await userEvent.keyboard("2");
    expect(screen.getByRole("button", { name: "a2" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("1-5 לבחירה · Enter לבדיקה")).toBeInTheDocument();
    await userEvent.keyboard("5");
    expect(screen.getByRole("button", { name: "b5" })).toHaveAttribute("aria-pressed", "true");
    // Every part has a pick, so a number key has nothing left to fill and the hint drops it.
    expect(screen.getByText("Enter לבדיקה")).toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({
      answers: [
        { answer_type: "choice", part_id: "p1", chosen_index: 1 },
        { answer_type: "choice", part_id: "p2", chosen_index: 4 },
      ],
    });
  });

  it.each(["dialog", "menu"])("leaves every key to an open %s", async (role) => {
    const sent = serveRound([NINE_OPTIONS_Q]);
    await startSession();
    await userEvent.click(await screen.findByRole("button", { name: "a" }));
    const overlay = document.createElement("div");
    overlay.setAttribute("role", role);
    document.body.appendChild(overlay);
    for (const key of ["2", "3", "4", "5", "6", "7", "8", "9"]) {
      fireEvent.keyDown(window, { key });
      expect(screen.getByRole("button", { name: "a" })).toHaveAttribute("aria-pressed", "true");
    }
    await userEvent.click(screen.getByRole("button", { name: "b" }));
    fireEvent.keyDown(window, { key: "1" });
    fireEvent.keyDown(window, { key: "Enter" });
    overlay.remove();
    // Only this check is sent, still with the clicked option.
    fireEvent.keyDown(window, { key: "Enter" });
    await screen.findByRole("button", { name: "סיכום" });
    expect(sent.map(({ body }) => body)).toEqual([
      { answers: [{ answer_type: "choice", part_id: "1", chosen_index: 1 }] },
    ]);
  });

  it("leaves the keys to the open course menu", async () => {
    serveRound([CHOICE_Q]);
    await startSession();
    await screen.findByText(CHOICE_Q.prompt);
    await userEvent.click(screen.getByRole("button", { name: /החלפת קורס/ }));
    await screen.findByRole("menu");
    await userEvent.keyboard("2");
    expect(screen.getByRole("button", { name: "201", hidden: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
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

it("saves ticked rubric items with Enter, from the ticked box", async () => {
  const sent = serveRound([RUBRIC_Q]);
  await startSession();
  await screen.findByText(RUBRIC_Q.prompt);
  await clickBar("בדיקה");
  const item = await screen.findByRole("checkbox", { name: /התשובה תואמת/ });
  await userEvent.click(item);
  expect(item).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(await screen.findByText("קיבלתם 1 מתוך 1 נקודות.")).toBeInTheDocument();
  expect(sent[1]).toEqual({
    method: "PATCH",
    body: { rubric: [{ answer_type: "rubric", part_id: "1", ticked: ["1"] }] },
  });
});

it("lists an unticked rubric question as waiting, not as a mistake to retry", async () => {
  serveRound([RUBRIC_Q]);
  await startSession();
  await screen.findByText(RUBRIC_Q.prompt);
  await clickBar("בדיקה");
  await screen.findByRole("checkbox", { name: /התשובה תואמת/ });
  await clickBar("סיכום");
  const waiting = await screen.findByRole("region", { name: "שאלות שמחכות לסימון לפי המחוון" });
  expect(within(waiting).getByText(RUBRIC_Q.prompt)).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "שאלות שטעיתם בהן" })).toBeNull();
  expect(screen.queryByRole("button", { name: /תרגול מחדש/ })).toBeNull();
});
