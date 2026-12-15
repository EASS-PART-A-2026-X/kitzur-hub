/**
 * Mock exam results and rubric self-grading: score hero (below and above cap), topic breakdown,
 * immediate PATCH /rubric updates, rewatch links and save-to-practice.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { MockExamAttemptDetail, MockExamRubricBody } from "../src/api/types";
import { submittedAttempt } from "./mockExamFixtures";
import { serveMockExamAttempt } from "./msw/mockExams";
import { renderRoute } from "./render";

const ATTEMPT_ROUTE = "/courses/1/exams/50/attempts/90";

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
  const added = ticked.length * 15;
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

describe("Mock exam results", () => {
  it("shows capped score hero below cap, elapsed time, ungraded rubric count and topic breakdown", async () => {
    serveMockExamAttempt(submittedAttempt());
    renderRoute(ATTEMPT_ROUTE);

    const hero = await screen.findByRole("region", { name: "הציון במבחן" });
    expect(within(hero).getByTestId("exam-score")).toHaveTextContent("80");
    expect(within(hero).getByText("מתוך 100")).toBeInTheDocument();
    expect(within(hero).queryByText(/מעל התקרה/)).toBeNull();
    expect(within(hero).getByText("זמן פתרון: 42:15")).toBeInTheDocument();
    expect(within(hero).getByText("נותר סעיף מחוון אחד לסימון")).toBeInTheDocument();

    const topics = screen.getByRole("region", { name: "לפי נושא" });
    expect(within(topics).getByText("תכנון דינמי")).toHaveAttribute("dir", "rtl");
    expect(within(topics).getByText("50 מתוך 50")).toBeInTheDocument();
    expect(within(topics).getByText("Dynamic Programming Proofs")).toHaveAttribute("dir", "ltr");
    expect(within(topics).getByText("30 מתוך 55")).toBeInTheDocument();
  });

  it("shows raw earned note when earned points exceed the cap", async () => {
    serveMockExamAttempt(submittedAttempt({ earned_points: 105, capped_points: 100 }));
    renderRoute(ATTEMPT_ROUTE);

    const hero = await screen.findByRole("region", { name: "הציון במבחן" });
    expect(within(hero).getByTestId("exam-score")).toHaveTextContent("100");
    expect(within(hero).getByText("צברתם 105 נק׳, מעל התקרה")).toBeInTheDocument();
  });

  it("patches rubric ticks on click and immediately updates score hero and topic breakdown", async () => {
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
    expect(screen.queryByText(/סעיף מחוון/)).toBeNull();
    const topics = screen.getByRole("region", { name: "לפי נושא" });
    expect(within(topics).getByText("45 מתוך 55")).toBeInTheDocument();

    // Ticking a second item sends both ids and pushes total above cap (110 -> capped at 100).
    const secondBox = screen.getByRole("checkbox", { name: /הוכחת צעד האינדוקציה/ });
    await userEvent.click(secondBox);
    await waitFor(() => expect(calls.rubrics).toHaveLength(2));
    expect(calls.rubrics[1].rubric[0].ticked).toEqual(["r1", "r2"]);
    expect(await screen.findByText("צברתם 110 נק׳, מעל התקרה")).toBeInTheDocument();
  });

  it("renders rewatch links and flips save-to-practice to a saved badge with practice link", async () => {
    const calls = serveMockExamAttempt(submittedAttempt());
    renderRoute(ATTEMPT_ROUTE);

    const q1 = await screen.findByRole("region", { name: "שאלה 1" });
    const rewatch = within(q1).getByRole("link", { name: "צפייה בהרצאה ב-04:15" });
    expect(rewatch).toHaveTextContent("▶ 04:15");
    expect(rewatch).toHaveAttribute("href", "/courses/1/lectures/10?seg=7");

    const saveButtons = within(q1).getAllByRole("button", { name: "שמור לתרגול" });
    await userEvent.click(saveButtons[0]);

    await waitFor(() =>
      expect(calls.savedParts).toEqual([{ examId: 50, questionId: 101, partId: "p1" }]),
    );
    expect(await within(q1).findByText("נשמר לתרגול")).toBeInTheDocument();
    expect(within(q1).getByRole("link", { name: "לתרגול" })).toHaveAttribute(
      "href",
      "/courses/1/practice",
    );
  });
});
