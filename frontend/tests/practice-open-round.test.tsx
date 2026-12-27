/**
 * A practice round survives a reload and is offered again, ends early on its own results, and is
 * dropped once it is finished or its questions are gone; also the way a checked answer's
 * explanation is brought into view.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import type { AttemptResult, PracticeQuestion } from "../src/api/types";
import { STORAGE_KEYS } from "../src/config/storage";
import { courseRoundId, lectureRoundId } from "../src/lib/practiceRound";
import { LECTURE, LECTURE_DETAIL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { clickBar, startSession } from "./practiceActions";
import { CHOICE_Q } from "./practiceFixtures";
import { renderRoute } from "./render";

const PAGE = "/courses/1/practice";
const FIRST = { ...CHOICE_Q, id: 21, prompt: "שאלה ראשונה" };
const SECOND = { ...CHOICE_Q, id: 22, prompt: "שאלה שנייה" };
const THIRD = { ...CHOICE_Q, id: 23, prompt: "שאלה שלישית" };
const CONTINUE = "המשך התרגול";
const STOP = "סיום עכשיו";
const NEXT = "השאלה הבאה";
const COURSE_KEY = `${STORAGE_KEYS.practiceRound}.${courseRoundId(1)}`;
const LECTURE_KEY = `${STORAGE_KEYS.practiceRound}.${lectureRoundId(LECTURE.id)}`;

/** A graded pick, wrong for every question. @param questionId The question. */
const wrong = (questionId: number): AttemptResult => ({
  id: questionId * 10,
  question_id: questionId,
  correct: false,
  earned_points: 0,
  max_points: 1,
  part_results: [
    {
      part_id: "1",
      answer_type: "choice",
      answered: true,
      counted: true,
      correct: false,
      earned: 0,
      points: 1,
      correct_index: 2,
      explanation: "כי ככה זה עובד.",
    },
  ],
});

/**
 * Serve questions that tests can delete while the page is closed.
 *
 * @returns The live list and every requested list of question ids.
 */
function serveQuestions() {
  const state = {
    questions: [FIRST, SECOND, THIRD] as PracticeQuestion[],
    asked: [] as string[][],
  };
  serveFrame({ lectures: [LECTURE] });
  server.use(
    http.get(apiUrl("/lectures/5"), () => HttpResponse.json(LECTURE_DETAIL)),
    http.get(apiUrl("/courses/1/practice/summary"), () =>
      HttpResponse.json({
        questions: 3,
        attempted_questions: 0,
        attempts: 0,
        correct_attempts: 0,
        accuracy: null,
      }),
    ),
    http.get(apiUrl("/courses/1/practice"), ({ request }) => {
      const only = new URL(request.url).searchParams.getAll("question_id");
      state.asked.push(only);
      const found = state.questions.filter(({ id }) => !only.length || only.includes(String(id)));
      // The backend shuffles, so a continued round must restore its own order.
      return HttpResponse.json(only.length > 0 ? found.reverse() : found);
    }),
    http.post(apiUrl("/questions/:id/attempts"), ({ params }) =>
      HttpResponse.json(wrong(Number(params.id)), { status: 201 }),
    ),
  );
  return state;
}

/** Pick the first option of the question on screen and check it. */
async function answer() {
  await userEvent.click(await screen.findByRole("button", { name: "200" }));
  await clickBar("בדיקה");
}

/** Start a round, answer its first question, pick on the second and close the page. */
async function leaveOnSecondQuestion() {
  const { unmount } = await startSession();
  await answer();
  await clickBar(NEXT);
  await screen.findByText(SECOND.prompt);
  await userEvent.click(screen.getByRole("button", { name: "404" }));
  unmount();
}

describe("a round left open", () => {
  it("is offered after a reload and goes on where it stopped", async () => {
    serveQuestions();
    await leaveOnSecondQuestion();
    renderRoute(PAGE);
    expect(await screen.findByText(/הגעתם לשאלה 2 מתוך 3/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: CONTINUE }));
    expect(await screen.findByText(SECOND.prompt)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "404" })).toHaveAttribute("aria-pressed", "true");
    // The first answer still counts at the end.
    await userEvent.click(screen.getByRole("button", { name: STOP }));
    expect(await screen.findByText("עניתם נכון על 0 מתוך 1.")).toBeInTheDocument();
  });

  it("skips a question deleted meanwhile, also when its id was reused", async () => {
    const state = serveQuestions();
    await leaveOnSecondQuestion();
    state.questions = [FIRST, { ...SECOND, prompt: "שאלה אחרת לגמרי" }, THIRD];
    renderRoute(PAGE);
    expect(await screen.findByText(/הגעתם לשאלה 2 מתוך 2/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: CONTINUE }));
    expect(await screen.findByText(THIRD.prompt)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "404" })).toHaveAttribute("aria-pressed", "false");
  });

  it("is not offered when none of its open questions exist any more", async () => {
    const state = serveQuestions();
    await leaveOnSecondQuestion();
    state.questions = [FIRST];
    renderRoute(PAGE);
    expect(await screen.findByRole("button", { name: "תרגול שאלות קיימות" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: CONTINUE })).toBeNull();
  });

  it("can be given up for a new one", async () => {
    serveQuestions();
    await leaveOnSecondQuestion();
    renderRoute(PAGE);
    await userEvent.click(await screen.findByRole("button", { name: "תרגול חדש" }));
    expect(await screen.findByRole("button", { name: "תרגול שאלות קיימות" })).toBeInTheDocument();
    expect(window.localStorage.getItem(COURSE_KEY)).toBeNull();
  });

  it("is ignored when the stored value is corrupt", async () => {
    serveQuestions();
    window.localStorage.setItem(COURSE_KEY, '{"questions":[{"id":"x"}],"position":0}');
    renderRoute(PAGE);
    expect(await screen.findByRole("button", { name: "תרגול שאלות קיימות" })).toBeInTheDocument();
  });

  it("is offered on the lecture's own practice tab too", async () => {
    serveQuestions();
    const tab = { name: /^תרגול/ };
    const { unmount } = renderRoute("/courses/1/lectures/5");
    await userEvent.click(await screen.findByRole("tab", tab));
    await answer();
    await waitFor(() => expect(window.localStorage.getItem(LECTURE_KEY)).not.toBeNull());
    unmount();
    renderRoute("/courses/1/lectures/5");
    await userEvent.click(await screen.findByRole("tab", tab));
    await userEvent.click(await screen.findByRole("button", { name: CONTINUE }));
    expect(await screen.findByText(FIRST.prompt)).toBeInTheDocument();
    expect(screen.getByText("לא בדיוק")).toBeInTheDocument();
  });
});

describe("finishing early", () => {
  it("shows the answered questions' score, retries the misses and forgets the round", async () => {
    const state = serveQuestions();
    await startSession();
    await answer();
    await clickBar(NEXT);
    await answer();
    await userEvent.click(screen.getByRole("button", { name: STOP }));
    expect(await screen.findByText("עניתם נכון על 0 מתוך 2.")).toBeInTheDocument();
    expect(screen.getByText("עצרתם לפני הסוף: 2 מתוך 3 שאלות.")).toBeInTheDocument();
    expect(screen.queryByText(THIRD.prompt)).toBeNull();
    expect(window.localStorage.getItem(COURSE_KEY)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /תרגול מחדש של שתי/ }));
    await waitFor(() => expect(state.asked.at(-1)).toEqual(["21", "22"]));
  });

  it("goes straight back when nothing was answered", async () => {
    serveQuestions();
    await startSession();
    await userEvent.click(await screen.findByRole("button", { name: "404" }));
    await userEvent.click(screen.getByRole("button", { name: STOP }));
    expect(await screen.findByRole("button", { name: "התחלת תרגול" })).toBeInTheDocument();
    expect(window.localStorage.getItem(COURSE_KEY)).toBeNull();
  });
});

it("scrolls to the explanation of a checked answer", async () => {
  serveQuestions();
  await startSession();
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  await answer();
  const explanation = await screen.findByText("כי ככה זה עובד.");
  await waitFor(() => expect(scroll).toHaveBeenCalled());
  expect(scroll.mock.contexts.at(-1)).toContainElement(explanation);
  scroll.mockRestore();
});
