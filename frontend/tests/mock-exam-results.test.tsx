/**
 * Mock exam results and rubric self-grading: score hero (below and above cap), topic breakdown,
 * immediate PATCH /rubric updates, rewatch links and save-to-practice.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { queryKeys } from "../src/api/keys";
import type { MockExamAttemptDetail, MockExamRubricBody } from "../src/api/types";
import { examDraftKey } from "../src/lib/examDraft";
import { SAVED_PRACTICE_QUESTION, submittedAttempt } from "./mockExamFixtures";
import { serveMockExamAttempt } from "./msw/mockExams";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const ATTEMPT_ROUTE = "/courses/1/exams/50/attempts/90";

afterEach(() => window.localStorage.clear());

/**
 * Recompute rubric points for question 102 in tests when ticks change.
 *
 * @param body The PATCH /rubric payload.
 * @param prev Previous attempt state.
 * @returns Updated attempt with new earned, capped and topic scores.
 */
function applyRubricTick(
  body: MockExamRubricBody,
  prev: MockExamAttemptDetail,
): MockExamAttemptDetail {
  const entry = body.rubric[0];
  const ticked = entry?.ticked ?? [];
  const part = prev.question_results
    .flatMap((q) => q.part_results)
    .find((item) => item.part_id === entry?.part_id);
  const added = (part?.rubric ?? [])
    .filter((item) => ticked.includes(item.id))
    .reduce((sum, item) => sum + item.points, 0);
  const q2Earned = 30 + added;
  const totalEarned = 50 + q2Earned;
  const capped = Math.min(totalEarned, prev.max_points);
  return {
    ...prev,
    earned_points: totalEarned,
    capped_points: capped,
    question_results: prev.question_results.map((q) =>
      q.question_id !== body.question_id
        ? q
        : {
            ...q,
            earned_points: q2Earned,
            part_results: q.part_results.map((part) =>
              part.part_id !== entry.part_id
                ? part
                : { ...part, answered: true, correct: added >= 15, earned: added, ticked },
            ),
          },
    ),
    topic_scores: prev.topic_scores.map((topic) =>
      topic.topic === "Dynamic Programming Proofs" ? { ...topic, earned_points: q2Earned } : topic,
    ),
  };
}

/**
 * Fully graded variant of the default submitted attempt (no ungraded rubric parts remaining).
 *
 * @param overrides Fields to override on the attempt.
 * @returns Fully graded attempt detail.
 */
function fullyGradedAttempt(overrides: Partial<MockExamAttemptDetail> = {}): MockExamAttemptDetail {
  const base = submittedAttempt();
  return {
    ...base,
    fully_graded: true,
    question_results: base.question_results.map((q) => ({
      ...q,
      part_results: q.part_results.map((part) =>
        part.answer_type === "rubric" ? { ...part, answered: true, ticked: ["r1"] } : part,
      ),
    })),
    ...overrides,
  };
}

describe("Mock exam results", () => {
  it("shows interim points, waiting count and open points instead of a final score while parts are ungraded", async () => {
    serveMockExamAttempt(submittedAttempt());
    renderRoute(ATTEMPT_ROUTE);

    const hero = await screen.findByRole("region", { name: "ניקוד ביניים" });
    expect(within(hero).getByTestId("exam-score")).toHaveTextContent("80נק׳ בינתיים");
    expect(within(hero).queryByText("מתוך 100")).toBeNull();
    expect(within(hero).getByText("נותר סעיף מחוון אחד לסימון")).toBeInTheDocument();
    expect(within(hero).getByText("עוד 20 נק׳ פתוחות לסימון")).toBeInTheDocument();
    expect(within(hero).getByText("זמן פתרון: 42:15")).toBeInTheDocument();

    const topics = screen.getByRole("region", { name: "לפי נושא" });
    expect(within(topics).getByText("תכנון דינמי")).toHaveAttribute("dir", "rtl");
    expect(within(topics).getByText("50 מתוך 50")).toBeInTheDocument();
    expect(within(topics).getByText("Dynamic Programming Proofs")).toHaveAttribute("dir", "ltr");
    // Ungraded topic must not present open points as lost (30 of 55); it shows points so far and waiting count.
    expect(within(topics).queryByText("30 מתוך 55")).toBeNull();
    expect(within(topics).getByText("30 נק׳ בינתיים")).toBeInTheDocument();
    expect(within(topics).getByText("ממתין סעיף אחד לסימון")).toBeInTheDocument();

    // No real gaps yet while q2c is ungraded -> study-next shows only the pending update note.
    const studyNext = screen.getByRole("region", { name: "מה לתרגל עכשיו" });
    expect(
      within(studyNext).getByText("הרשימה תתעדכן לאחר סימון סעיפי המחוון."),
    ).toBeInTheDocument();
    expect(within(studyNext).queryAllByRole("listitem")).toHaveLength(0);
  });

  it("shows final score and raw earned note when all parts are graded and earned exceeds cap", async () => {
    serveMockExamAttempt(fullyGradedAttempt({ earned_points: 105, capped_points: 100 }));
    renderRoute(ATTEMPT_ROUTE);

    const hero = await screen.findByRole("region", { name: "הציון במבחן" });
    expect(within(hero).getByTestId("exam-score")).toHaveTextContent("100");
    expect(within(hero).getByText("מתוך 100")).toBeInTheDocument();
    expect(within(hero).getByText("צברתם 105 נק׳, יותר מהתקרה")).toBeInTheDocument();
  });

  it("shows up to three biggest really-lost topic gaps with pending note when other parts still wait", async () => {
    const gradedBase = fullyGradedAttempt();
    serveMockExamAttempt({
      ...gradedBase,
      topic_scores: [
        { topic: "תכנון דינמי", earned_points: 50, max_points: 50 },
        { topic: "Small Gap", earned_points: 19, max_points: 20 },
        { topic: "Dynamic Programming Proofs", earned_points: 30, max_points: 55 },
        { topic: "Graphs", earned_points: 10, max_points: 45 },
        { topic: "Greedy", earned_points: 10, max_points: 20 },
      ],
    });
    renderRoute(ATTEMPT_ROUTE);

    const studyNext = await screen.findByRole("region", { name: "מה לתרגל עכשיו" });
    expect(within(studyNext).queryByText("הרשימה תתעדכן לאחר סימון סעיפי המחוון.")).toBeNull();
    const rows = within(studyNext).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Graphs");
    expect(rows[0]).toHaveTextContent("חסרות 35 נק׳");
    expect(rows[1]).toHaveTextContent("Dynamic Programming Proofs");
    expect(rows[1]).toHaveTextContent("חסרות 25 נק׳");
    expect(within(rows[1]).getByRole("link", { name: "לקטע בתמלול ב-08:30" })).toHaveAttribute(
      "href",
      "/courses/1/lectures/10?seg=12",
    );
    expect(within(rows[1]).getByRole("link", { name: "תרגול הנושא" })).toHaveAttribute(
      "href",
      "/courses/1/practice?lectureId=10",
    );
    expect(rows[2]).toHaveTextContent("Greedy");
    expect(within(studyNext).queryByText("Small Gap")).toBeNull();
  });

  it("shows both real gaps and the pending update line while ungraded parts remain", async () => {
    const base = submittedAttempt();
    serveMockExamAttempt({
      ...base,
      topic_scores: [
        { topic: "תכנון דינמי", earned_points: 50, max_points: 50 },
        { topic: "Dynamic Programming Proofs", earned_points: 30, max_points: 55 },
        { topic: "Graphs", earned_points: 10, max_points: 30 },
      ],
    });
    renderRoute(ATTEMPT_ROUTE);

    const studyNext = await screen.findByRole("region", { name: "מה לתרגל עכשיו" });
    expect(
      within(studyNext).getByText("הרשימה תתעדכן לאחר סימון סעיפי המחוון."),
    ).toBeInTheDocument();
    const rows = within(studyNext).getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Graphs");
    expect(rows[0]).toHaveTextContent("חסרות 20 נק׳");
    expect(within(studyNext).queryByText("Dynamic Programming Proofs")).toBeNull();
  });

  it("patches rubric ticks on click, updates hero to final score once graded, and lets finish button grade 0-point rubric", async () => {
    const calls = serveMockExamAttempt(submittedAttempt(), undefined, applyRubricTick);
    renderRoute(ATTEMPT_ROUTE);

    expect(await screen.findByText("אינדוקציה על מספר הפריטים.")).toBeInTheDocument();
    const firstBox = screen.getByRole("checkbox", { name: /הגדרת תת-בעיה מדויקת/ });
    await userEvent.click(firstBox);

    await waitFor(() => expect(calls.rubrics).toHaveLength(1));
    expect(calls.rubrics[0]).toEqual({
      question_id: 102,
      rubric: [{ answer_type: "rubric", part_id: "q2c", ticked: ["r1"] }],
    });
    expect(await screen.findByTestId("exam-score")).toHaveTextContent("95");
    expect(screen.getByText("מתוך 100")).toBeInTheDocument();
    expect(screen.queryByText(/סעיף מחוון/)).toBeNull();
    const topics = screen.getByRole("region", { name: "לפי נושא" });
    expect(within(topics).getByText("45 מתוך 55")).toBeInTheDocument();

    // Ticking a second item sends both ids and pushes total above cap (105 -> capped at 100).
    const secondBox = screen.getByRole("checkbox", { name: /הוכחת צעד האינדוקציה/ });
    await userEvent.click(secondBox);
    await waitFor(() => expect(calls.rubrics).toHaveLength(2));
    expect(calls.rubrics[1].rubric[0].ticked).toEqual(["r1", "r2"]);
    expect(await screen.findByText("צברתם 105 נק׳, יותר מהתקרה")).toBeInTheDocument();
  });

  it("collapses finished questions, opens ungraded ones, finishes grading with one action, and exposes one save action per open question", async () => {
    window.localStorage.setItem(
      examDraftKey(90),
      '{"101":{"p1":{"chosen":null,"value":"15","ticked":[]}}}',
    );
    const calls = serveMockExamAttempt(submittedAttempt(), undefined, applyRubricTick);
    renderRoute(ATTEMPT_ROUTE);

    expect(
      await screen.findByRole("heading", { level: 1, name: "מבחן לדוגמה #1" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem(examDraftKey(90))).toBeNull());

    // Q1 is finished so it starts collapsed; Q2 needs self-grading so it starts open.
    const q1 = screen.getByRole("region", { name: "שאלה 1" });
    const q2 = screen.getByRole("region", { name: "שאלה 2" });
    expect(within(q1).getByRole("button", { name: /^שאלה 1/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(within(q2).getByRole("button", { name: /^שאלה 2/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    // The toggle's name carries what is on it, so a screen reader hears the state and the score.
    expect(
      within(q2).getByRole("button", { name: /^שאלה 2.*ממתין לסימון.*30 נק׳ בינתיים/ }),
    ).toBeInTheDocument();
    expect(within(q2).getByText("נתונים משאלה 1")).toBeInTheDocument();
    expect(within(q2).getAllByRole("button", { name: "שמירה לתרגול" })).toHaveLength(1);

    // Clicking "finish grading" grades untouched rubric parts with 0 ticks and collapses Q2.
    await userEvent.click(within(q2).getByRole("button", { name: "סיום סימון השאלה" }));
    await waitFor(() => expect(calls.rubrics).toHaveLength(1));
    expect(calls.rubrics[0]).toEqual({
      question_id: 102,
      rubric: [{ answer_type: "rubric", part_id: "q2c", ticked: [] }],
    });
    await waitFor(() =>
      expect(within(q2).getByRole("button", { name: /^שאלה 2/ })).toHaveAttribute(
        "aria-expanded",
        "false",
      ),
    );
    // The pressed button is gone, so focus waits on the question's toggle.
    expect(within(q2).getByRole("button", { name: /^שאלה 2/ })).toHaveFocus();
    expect(within(q2).getByText("30 מתוך 55 נק׳")).toBeInTheDocument();

    // Expanding Q1 shows rewatch link and one single Save to Practice button for the question.
    await userEvent.click(within(q1).getByRole("button", { name: /^שאלה 1/ }));
    const rewatch = within(q1).getByRole("link", { name: "לקטע בתמלול ב-04:15" });
    expect(rewatch).toHaveTextContent("▶ 04:15");
    expect(rewatch).toHaveAttribute("dir", "ltr");
    expect(rewatch).toHaveAttribute("href", "/courses/1/lectures/10?seg=7");

    const saveButtons = within(q1).getAllByRole("button", { name: "שמירה לתרגול" });
    expect(saveButtons).toHaveLength(1);
    await userEvent.click(saveButtons[0]);

    await waitFor(() =>
      expect(calls.savedParts).toEqual([
        { examId: 50, questionId: 101, partId: "p1" },
        { examId: 50, questionId: 101, partId: "p2" },
      ]),
    );
    expect(await within(q1).findByText("נשמר לתרגול")).toBeInTheDocument();
    expect(within(q1).getByRole("link", { name: "מעבר לתרגול" })).toHaveAttribute(
      "href",
      "/courses/1/practice",
    );
  });

  it("saves only the missing parts when a partly failed save is retried", async () => {
    const saved: string[] = [];
    let failSecond = true;
    serveMockExamAttempt(submittedAttempt());
    server.use(
      http.post(
        apiUrl("/mock-exams/50/questions/101/parts/:partId/save-to-practice"),
        ({ params }) => {
          if (params.partId === "p2" && failSecond) {
            failSecond = false;
            return HttpResponse.json({ detail: "down" }, { status: 500 });
          }
          saved.push(String(params.partId));
          return HttpResponse.json(SAVED_PRACTICE_QUESTION, { status: 201 });
        },
      ),
    );
    renderRoute(ATTEMPT_ROUTE);
    const q1 = await screen.findByRole("region", { name: "שאלה 1" });
    await userEvent.click(within(q1).getByRole("button", { name: /^שאלה 1/ }));

    await userEvent.click(within(q1).getByRole("button", { name: "שמירה לתרגול" }));
    await waitFor(() => expect(failSecond).toBe(false));
    const retry = within(q1).getByRole("button", { name: "שמירה לתרגול" });
    await waitFor(() => expect(retry).toBeEnabled());
    expect(within(q1).queryByText("נשמר לתרגול")).toBeNull();
    await userEvent.click(retry);

    expect(await within(q1).findByText("נשמר לתרגול")).toBeInTheDocument();
    expect(saved).toEqual(["p1", "p2"]);
  });

  it("invalidates both practice summary and per-lecture counts after saving to practice", async () => {
    serveMockExamAttempt(submittedAttempt());
    const { queryClient } = renderRoute(ATTEMPT_ROUTE);
    queryClient.setQueryData(queryKeys.practice.summary(1), { total_questions: 0 });
    queryClient.setQueryData(queryKeys.practice.counts(1), []);
    const q1 = await screen.findByRole("region", { name: "שאלה 1" });
    await userEvent.click(within(q1).getByRole("button", { name: /^שאלה 1/ }));
    await userEvent.click(within(q1).getByRole("button", { name: "שמירה לתרגול" }));
    await within(q1).findByText("נשמר לתרגול");
    expect(queryClient.getQueryState(queryKeys.practice.summary(1))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(queryKeys.practice.counts(1))?.isInvalidated).toBe(true);
  });

  it("applies optimistic rubric tick #2 and uncheck while in flight, and rolls back on error", async () => {
    let state = submittedAttempt();
    const patchGate: { release: (res: Response) => void } = { release: () => undefined };
    serveMockExamAttempt(state);
    server.use(
      http.get(apiUrl("/mock-exam-attempts/90"), () => HttpResponse.json(state)),
      http.patch(apiUrl("/mock-exam-attempts/90/rubric"), async ({ request }) => {
        const body = (await request.json()) as MockExamRubricBody;
        return new Promise<Response>((resolve) => {
          patchGate.release = (res) => {
            if (res.ok) state = applyRubricTick(body, state);
            resolve(res);
          };
        });
      }),
    );
    renderRoute(ATTEMPT_ROUTE);

    const firstBox = await screen.findByRole("checkbox", { name: /הגדרת תת-בעיה מדויקת/ });
    const secondBox = screen.getByRole("checkbox", { name: /הוכחת צעד האינדוקציה/ });

    // Tick #1: resolves so result.answered becomes true.
    await userEvent.click(firstBox);
    expect(firstBox).toBeChecked();
    const afterTick1 = applyRubricTick(
      { question_id: 102, rubric: [{ answer_type: "rubric", part_id: "q2c", ticked: ["r1"] }] },
      state,
    );
    patchGate.release(HttpResponse.json(afterTick1));
    await waitFor(() => expect(firstBox).toBeEnabled());

    // Tick #2: optimistically checked while PATCH is still in flight.
    await userEvent.click(secondBox);
    expect(secondBox).toBeChecked();
    expect(secondBox).toBeDisabled();
    const afterTick2 = applyRubricTick(
      {
        question_id: 102,
        rubric: [{ answer_type: "rubric", part_id: "q2c", ticked: ["r1", "r2"] }],
      },
      afterTick1,
    );
    patchGate.release(HttpResponse.json(afterTick2));
    await waitFor(() => expect(secondBox).toBeEnabled());
    expect(secondBox).toBeChecked();

    // Uncheck #2: optimistically unchecked while in flight, then rolled back on 500.
    await userEvent.click(secondBox);
    expect(secondBox).not.toBeChecked();
    patchGate.release(HttpResponse.json({ detail: "save failed" }, { status: 500 }));
    await waitFor(() => expect(secondBox).toBeChecked());
    expect(secondBox).toBeEnabled();
  });
});
