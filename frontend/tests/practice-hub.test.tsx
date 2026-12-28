/**
 * Practice hub: Night Studio mode cards, scalable per-lecture question bank with 1-click practice
 * or creation, general course-wide questions row, and wide hub vs. narrow session layout.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import type { Lecture, PracticeLectureCount, PracticeSummary } from "../src/api/types";
import { courseOnlyCounts } from "../src/lib/practiceCounts";
import { LECTURE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { CHOICE_Q } from "./practiceFixtures";
import { renderRoute } from "./render";

const PAGE = "/courses/1/practice";
const EMPTY_LECTURE: Lecture = { ...LECTURE, id: 6, title: "הרצאה בלי שאלות" };
const NO_TRANSCRIPT: Lecture = { ...LECTURE, id: 7, title: "הרצאה בלי תמלול", segment_count: 0 };

const COUNTS: PracticeLectureCount[] = [
  { lecture_id: LECTURE.id, questions: 6, answer_types: { choice: 4, final: 0, rubric: 2 } },
  { lecture_id: null, questions: 3, answer_types: { choice: 1, final: 2, rubric: 0 } },
];

const SUMMARY: PracticeSummary = {
  questions: 9,
  attempted_questions: 0,
  attempts: 0,
  correct_attempts: 0,
  accuracy: null,
};

/**
 * Serve a course with a populated lecture, an empty transcribed lecture, an untranscribed lecture
 * and general course-wide questions.
 *
 * @returns The last practice session query string requested.
 */
function serveHub() {
  const seen = { query: "" };
  serveFrame({ lectures: [LECTURE, EMPTY_LECTURE, NO_TRANSCRIPT] });
  server.use(
    http.get(apiUrl("/courses/1/practice/summary"), () => HttpResponse.json(SUMMARY)),
    http.get(apiUrl("/courses/1/practice/counts"), () => HttpResponse.json(COUNTS)),
    http.get(apiUrl("/courses/1/practice"), ({ request }) => {
      seen.query = new URL(request.url).search;
      return HttpResponse.json([CHOICE_Q]);
    }),
  );
  return seen;
}

describe("PracticeHub", () => {
  it("shows mode cards, per-lecture breakdown, general row, and starts a lecture round in one click", async () => {
    const seen = serveHub();
    renderRoute(PAGE);

    const existingCard = await screen.findByRole("button", { name: "תרגול שאלות קיימות" });
    expect(existingCard).toBeInTheDocument();
    expect(screen.getByText("9 שאלות מוכנות")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "יצירת תרגול חדש" })).toBeInTheDocument();
    expect(screen.getByText("שתי הרצאות עם תמלול")).toBeInTheDocument();

    const bank = screen.getByRole("region", { name: "מאגר השאלות לפי הרצאה" });
    const rows = within(bank).getAllByRole("listitem");
    expect(rows).toHaveLength(4);
    expect(
      within(rows[0]).getByText("6 שאלות · 4 שאלות אמריקאיות · שתי שאלות פתוחות"),
    ).toBeInTheDocument();
    expect(within(rows[1]).getByText("עוד אין שאלות · יש תמלול זמין")).toBeInTheDocument();
    expect(within(rows[2]).getByText("עוד אין שאלות · בלי תמלול")).toBeInTheDocument();
    expect(within(rows[2]).queryByRole("button")).toBeNull();
    expect(within(rows[3]).getByText("שאלות כלליות בקורס")).toBeInTheDocument();
    expect(
      within(rows[3]).getByText("3 שאלות · שאלה אמריקאית אחת · שתי שאלות תשובה קצרה"),
    ).toBeInTheDocument();

    // Landing hub uses full page width; starting a round narrows back to flashcard width.
    const pageBox = screen.getByRole("heading", { level: 1, name: "תרגול" }).closest(".kh-page");
    expect(pageBox).not.toHaveClass("kh-page-narrow");

    await userEvent.click(within(rows[0]).getByRole("button", { name: "תרגול הרצאה" }));
    expect(await screen.findByText(CHOICE_Q.prompt)).toBeInTheDocument();
    await waitFor(() => expect(seen.query).toBe("?count=10&lecture_id=5"));
    expect(pageBox).toHaveClass("kh-page-narrow");
  });

  it("opens the inline builder pre-selected when clicking create on an empty lecture row", async () => {
    serveHub();
    renderRoute(PAGE);

    const bank = await screen.findByRole("region", { name: "מאגר השאלות לפי הרצאה" });
    await userEvent.click(within(bank).getByRole("button", { name: "יצירת שאלות" }));
    expect(screen.getByRole("combobox", { name: "מאיזו הרצאה ליצור תרגול?" })).toHaveValue(
      EMPTY_LECTURE.title,
    );
    expect(screen.getByText("כמה שאלות ליצור?")).toBeInTheDocument();
  });

  it("returns from the setup panel back to the hub via the back link", async () => {
    serveHub();
    renderRoute(PAGE);

    await userEvent.click(await screen.findByRole("button", { name: "תרגול שאלות קיימות" }));
    expect(screen.getByRole("button", { name: "התחלת תרגול" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "חזרה לעמוד התרגול" }));
    expect(
      await screen.findByRole("region", { name: "מאגר השאלות לפי הרצאה" }),
    ).toBeInTheDocument();
  });
});

describe("courseOnlyCounts", () => {
  it("sums only rows without a lecture_id", () => {
    expect(courseOnlyCounts(COUNTS)).toEqual({
      questions: 3,
      byType: { choice: 1, final: 2, rubric: 0 },
    });
  });
});
