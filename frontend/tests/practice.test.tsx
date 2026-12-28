/**
 * Practice page: the builder's "practice existing" path into the setup, a session of a choice and
 * a rubric question (ticked after checking), a grading error on its part, the score, the setup
 * filters, and the deep link from a lecture.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import type { AttemptResult, PracticeSummary } from "../src/api/types";
import { LECTURE, LECTURE_DETAIL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { clickBar, openSetup } from "./practiceActions";
import { CHOICE_Q, NUMBER_Q, RUBRIC_Q } from "./practiceFixtures";
import { renderRoute } from "./render";

const SUMMARY: PracticeSummary = {
  questions: 2,
  attempted_questions: 0,
  attempts: 0,
  correct_attempts: 0,
  accuracy: null,
};

const CHOICE_RESULT: AttemptResult = {
  id: 1,
  question_id: 21,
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
      explanation: "204 בלי גוף.",
    },
  ],
};

const RUBRIC_SUBMITTED: AttemptResult = {
  id: 2,
  question_id: 22,
  correct: false,
  earned_points: 0,
  max_points: 1,
  part_results: [
    {
      part_id: "1",
      answer_type: "rubric",
      answered: false,
      counted: true,
      correct: false,
      earned: 0,
      points: 1,
      model_solution: "Problem, Actions, Result, Desired",
      rubric: [{ id: "1", text: "התשובה שלי תואמת את תשובת המודל", points: 1 }],
      ticked: [],
    },
  ],
};

const RUBRIC_TICKED: AttemptResult = {
  ...RUBRIC_SUBMITTED,
  correct: true,
  earned_points: 1,
  part_results: RUBRIC_SUBMITTED.part_results.map((part) => ({
    ...part,
    answered: true,
    correct: true,
    earned: 1,
    ticked: ["1"],
  })),
};

/**
 * Serve the course, its lectures, the practice totals and a session.
 *
 * @param questions Questions the session endpoint returns.
 * @param summary Totals the summary endpoint returns.
 * @returns A record of the last practice request's query string.
 */
function servePractice(questions: unknown[], summary: PracticeSummary = SUMMARY) {
  const seen = { query: "" };
  serveFrame({ lectures: [LECTURE] });
  server.use(
    http.get(apiUrl("/courses/1/practice/summary"), () => HttpResponse.json(summary)),
    http.get(apiUrl("/courses/1/practice"), ({ request }) => {
      seen.query = new URL(request.url).search;
      return HttpResponse.json(questions);
    }),
  );
  return seen;
}

/**
 * Record each attempt body sent for a question and answer with a fixed result.
 *
 * @param questionId The question.
 * @param result The graded attempt to return.
 * @param sent Where the request bodies are pushed.
 */
function serveAttempt(questionId: number, result: AttemptResult, sent: unknown[]) {
  server.use(
    http.post(apiUrl(`/questions/${questionId}/attempts`), async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json(result, { status: 201 });
    }),
  );
}

/**
 * Record each rubric update sent for an attempt and answer with a fixed result.
 *
 * @param attemptId The attempt.
 * @param result The regraded attempt to return.
 * @param sent Where the request bodies are pushed.
 */
function serveTicks(attemptId: number, result: AttemptResult, sent: unknown[]) {
  server.use(
    http.patch(apiUrl(`/attempts/${attemptId}/rubric`), async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json(result);
    }),
  );
}

describe("Practice page", () => {
  it("runs a session: a checked choice, then a self-graded rubric, then the score", async () => {
    const seen = servePractice([CHOICE_Q, RUBRIC_Q]);
    const sent: unknown[] = [];
    serveAttempt(21, CHOICE_RESULT, sent);
    serveAttempt(22, RUBRIC_SUBMITTED, sent);
    serveTicks(2, RUBRIC_TICKED, sent);
    renderRoute("/courses/1/practice");
    expect(await screen.findByText(/עוד לא תרגלתם/)).toBeInTheDocument();
    await openSetup();
    await userEvent.click(screen.getByRole("button", { name: "התחלת תרגול" }));

    expect(await screen.findByText(CHOICE_Q.prompt)).toBeInTheDocument();
    expect(screen.getByTestId("flashcard-question")).toBeInTheDocument();
    expect(seen.query).toBe("?count=10");
    const check = screen.getByRole("button", { name: "בדיקה" });
    expect(check).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "200" }));
    expect(screen.getByRole("button", { name: "200" })).toHaveAttribute("aria-pressed", "true");
    await clickBar("בדיקה");
    expect(await screen.findByText("204 בלי גוף.")).toBeInTheDocument();
    expect(screen.getByText("לא בדיוק")).toBeInTheDocument();
    expect(screen.queryByText("קיבלתם 0 מתוך 1 נקודות.")).toBeNull();
    expect(screen.getByRole("button", { name: /^נכון.*204$/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^לא נכון.*200$/ })).toBeDisabled();

    await clickBar("השאלה הבאה");
    expect(await screen.findByText(RUBRIC_Q.prompt)).toBeInTheDocument();
    expect(screen.queryByText("Problem, Actions, Result, Desired")).not.toBeInTheDocument();
    await clickBar("בדיקה");
    expect(await screen.findByText("Problem, Actions, Result, Desired")).toBeInTheDocument();
    expect(screen.getByText("סימנתם 0 מתוך 1 נק׳")).toBeInTheDocument();
    // Not graded yet, so there is no score to show.
    expect(screen.queryByText(/^קיבלתם/)).toBeNull();
    await userEvent.click(screen.getByRole("checkbox", { name: /התשובה שלי תואמת/ }));
    expect(screen.getByText("סימנתם 1 מתוך 1 נק׳")).toBeInTheDocument();
    await clickBar("שמירת הסימון");
    expect(await screen.findByText("קיבלתם 1 מתוך 1 נקודות.")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /התשובה שלי תואמת/ })).toBeDisabled();
    await clickBar("סיכום");

    expect(await screen.findByText("עניתם נכון על 1 מתוך 2.")).toBeInTheDocument();
    expect(screen.queryByText(/סך הכול/)).toBeNull();
    expect(sent).toEqual([
      { answers: [{ answer_type: "choice", part_id: "1", chosen_index: 0 }] },
      { answers: [] },
      { rubric: [{ answer_type: "rubric", part_id: "1", ticked: ["1"] }] },
    ]);
  });

  it("shows an answer the server cannot read under its part, and clears it on edit", async () => {
    servePractice([NUMBER_Q]);
    server.use(
      http.post(apiUrl("/questions/23/attempts"), () =>
        HttpResponse.json(
          { detail: { code: "number_invalid", part_id: "2", message: "Part '2' expects" } },
          { status: 422 },
        ),
      ),
    );
    renderRoute("/courses/1/practice");
    await openSetup();
    await userEvent.click(await screen.findByRole("button", { name: "התחלת תרגול" }));
    const [first, second] = await screen.findAllByRole("textbox", { name: "התשובה שלכם" });
    await userEvent.type(first, "4");
    await userEvent.type(second, "1_000");
    await clickBar("בדיקה");
    const failing = screen.getByRole("region", { name: "סעיף ב" });
    expect(await within(failing).findByText(/לא הצלחנו לקרוא מספר/)).toBeInTheDocument();
    const fine = screen.getByRole("region", { name: "סעיף א" });
    expect(within(fine).queryByText(/לא הצלחנו/)).not.toBeInTheDocument();
    await userEvent.type(second, "0");
    expect(within(failing).queryByText(/לא הצלחנו/)).not.toBeInTheDocument();
  });

  it("sends the chosen lecture, answer type and size", async () => {
    const seen = servePractice([CHOICE_Q]);
    renderRoute("/courses/1/practice");
    await openSetup();
    await userEvent.click(await screen.findByRole("combobox", { name: "על איזו הרצאה לתרגל?" }));
    await userEvent.click(await screen.findByRole("option", { name: new RegExp(LECTURE.title) }));
    await userEvent.click(screen.getByText("שאלה פתוחה"));
    await userEvent.click(within(screen.getByRole("main")).getByText("5"));
    await userEvent.click(screen.getByRole("button", { name: "התחלת תרגול" }));
    await waitFor(() => expect(seen.query).toBe("?count=5&lecture_id=5&answer_type=rubric"));
  });

  it("opens the creation form from the setup", async () => {
    servePractice([CHOICE_Q]);
    renderRoute("/courses/1/practice");
    await openSetup();
    await userEvent.click(await screen.findByRole("button", { name: "ליצירת שאלות חדשות מהרצאה" }));
    expect(screen.queryByRole("button", { name: "התחלת תרגול" })).toBeNull();
    expect(screen.getByText("כמה שאלות ליצור?")).toBeInTheDocument();
    // The open form still leads back to the existing questions.
    await openSetup();
    expect(screen.getByRole("button", { name: "התחלת תרגול" })).toBeInTheDocument();
  });

  it("offers every answer type in the setup", async () => {
    servePractice([]);
    renderRoute("/courses/1/practice");
    await openSetup();
    for (const label of ["הכל", "שאלה אמריקאית", "תשובה קצרה", "שאלה פתוחה"]) {
      expect(await screen.findByText(label)).toBeInTheDocument();
    }
  });

  it("starts a session on the lecture in the URL, once", async () => {
    const seen = servePractice([CHOICE_Q]);
    const { router } = renderRoute("/courses/1/practice?lectureId=5");
    expect(await screen.findByText(CHOICE_Q.prompt)).toBeInTheDocument();
    expect(seen.query).toBe("?count=10&lecture_id=5");
    await waitFor(() => expect(router.state.location.search).toBe(""));
    await userEvent.click(screen.getByRole("button", { name: "סיום עכשיו" }));
    expect(await screen.findByRole("combobox", { name: "על איזו הרצאה לתרגל?" })).toHaveValue(
      LECTURE.title,
    );
  });

  it.each(["abc", "999"])("shows the setup for lecture id %s in the URL", async (id) => {
    const seen = servePractice([CHOICE_Q]);
    renderRoute(`/courses/1/practice?lectureId=${id}`);
    await openSetup();
    expect(await screen.findByRole("button", { name: "התחלת תרגול" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "על איזו הרצאה לתרגל?" })).toHaveValue(
      "כל ההרצאות",
    );
    expect(seen.query).toBe("");
  });

  it("has no stat tile grid", async () => {
    servePractice([], {
      questions: 8,
      attempted_questions: 3,
      attempts: 4,
      correct_attempts: 3,
      accuracy: 0.75,
    });
    renderRoute("/courses/1/practice");
    expect(
      await screen.findByText(
        "עניתם עד עכשיו על 3 מתוך 8 השאלות בקורס. אחוז התשובות הנכונות: 75%.",
      ),
    ).toBeInTheDocument();
    for (const label of ["שאלות בקורס", "שאלות שתורגלו", "תשובות", "דיוק"]) {
      expect(screen.queryByRole("group", { name: label })).not.toBeInTheDocument();
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "תרגול שאלות קיימות" })).toBeInTheDocument();
  });

  it("says when no questions match", async () => {
    servePractice([]);
    renderRoute("/courses/1/practice");
    await openSetup();
    await userEvent.click(await screen.findByRole("button", { name: "התחלת תרגול" }));
    expect(await screen.findByText(/אין עדיין שאלות/)).toBeInTheDocument();
  });
});

describe("Lecture page", () => {
  it("opens the lecture's exercise mode on the exercise builder when empty", async () => {
    serveFrame({ lectures: [LECTURE] });
    servePractice([]);
    server.use(http.get(apiUrl("/lectures/5"), () => HttpResponse.json(LECTURE_DETAIL)));
    renderRoute("/courses/1/lectures/5");
    await userEvent.click(await screen.findByRole("tab", { name: /תרגול/ }));
    expect(await screen.findByRole("button", { name: "יצירת תרגול חדש" })).toBeInTheDocument();
  });
});
