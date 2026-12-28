/**
 * Lecture summary study sheet: open topic cards, the topic map, empty blocks hidden, and the
 * self-check reveal.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { LectureSummary } from "../src/api/types";
import { LectureSummaryView } from "../src/components/lecture/LectureSummaryView";
import { ANALYSIS } from "./lectureAnalysisFixtures";
import { renderWithProviders } from "./render";

/**
 * The fixture's summary, which the analyzed fixture always has.
 *
 * @returns The summary.
 */
function fixtureSummary(): LectureSummary {
  if (!ANALYSIS.summary) throw new Error("fixture has no summary");
  return ANALYSIS.summary;
}

const BASE = fixtureSummary();

const FULL: LectureSummary = {
  ...BASE,
  admin: ["השיעור הבא: Threads"],
  class_qa: [{ question: "האם PUT הוא idempotent?", answer: "כן, שליחה חוזרת לא משנה את התוצאה." }],
  lecturer_notes: [{ heading: "למבחן", items: ["לזכור את ההבדל בין 401 ל-403"] }],
  self_check: [{ question: "מה מחזיר שרת על שדה חסר?", answer: "קוד 422." }],
};

/**
 * Render the summary view with a no-op jump handler.
 *
 * @param summary The summary to show.
 * @returns The summary region.
 */
function renderSummary(summary: LectureSummary) {
  renderWithProviders(<LectureSummaryView summary={summary} onJump={vi.fn()} onAsk={vi.fn()} />);
  return screen.getByRole("region", { name: "סיכום ההרצאה" });
}

describe("LectureSummaryView", () => {
  it("shows every topic open with its lead, why line, bullets and example labels", () => {
    const summary = renderSummary(FULL);
    expect(within(summary).queryByRole("button", { expanded: false })).toBeNull();
    expect(within(summary).getByText(BASE.sections[0]?.what ?? "")).toBeVisible();
    expect(within(summary).getAllByText("למה צריך:")).toHaveLength(BASE.sections.length);
    expect(within(summary).getByText("2xx הצלחה")).toBeVisible();
    expect(within(summary).getByText("PATCH שולח רק את מה שהשתנה")).toBeVisible();
    for (const label of ["הבעיה", "הפתרון", "השורה התחתונה"]) {
      expect(within(summary).getByText(label)).toBeVisible();
    }
    expect(within(summary).getByText("שליחה")).toBeVisible();
    const glossary = within(summary).getByRole("region", { name: "מונחים" });
    expect(within(glossary).getByRole("rowheader", { name: "Idempotent" })).toBeInTheDocument();
  });

  it("lists every topic and later block in the topic map and scrolls to its card on click", async () => {
    const summary = renderSummary(FULL);
    const map = within(summary).getByRole("navigation", { name: "מפת נושאים" });
    const items = within(map).getAllByRole("button");
    expect(items.slice(BASE.sections.length).map((item) => item.textContent)).toEqual([
      "מונחים",
      "שאלות מהכיתה",
      "הערות המרצה",
      "בדיקה עצמית",
      "יש לי שאלה",
    ]);
    const card = document.getElementById("kh-sum-s2");
    expect(card).toHaveTextContent(BASE.sections[1]?.title ?? "");
    const scroll = vi.fn();
    if (card) card.scrollIntoView = scroll;
    await userEvent.click(within(map).getByRole("button", { name: /PATCH מול PUT/ }));
    expect(scroll).toHaveBeenCalledOnce();
  });

  it("shows the admin box, class questions and lecturer notes when present", () => {
    const summary = renderSummary(FULL);
    expect(within(summary).getByRole("region", { name: "מנהלות" })).toHaveTextContent("Threads");
    expect(within(summary).getByRole("region", { name: "שאלות מהכיתה" })).toBeInTheDocument();
    const notes = within(summary).getByRole("region", { name: "הערות המרצה" });
    expect(within(notes).getByRole("heading", { name: "למבחן" })).toBeInTheDocument();
  });

  it("hides the admin, questions, notes and self-check blocks when they are empty", () => {
    const summary = renderSummary(BASE);
    for (const name of ["מנהלות", "שאלות מהכיתה", "הערות המרצה", "בדיקה עצמית"]) {
      expect(within(summary).queryByRole("region", { name })).toBeNull();
    }
    expect(within(summary).getByText(BASE.overview)).toBeVisible();
  });

  it("keys repeated AI texts apart", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const [section] = BASE.sections;
    const steps = ["בדיקה", "עדכון", "בדיקה"];
    const repeated = { ...section, how: steps, flow: { label: "", steps } };
    const twice = <T,>(items: T[]): T[] => [...items, ...items];
    renderSummary({
      ...FULL,
      sections: [repeated, repeated],
      admin: twice(FULL.admin),
      glossary: twice([{ term: "API", definition: "ממשק" }]),
      class_qa: twice(FULL.class_qa),
      lecturer_notes: twice([{ heading: "למבחן", items: ["לזכור", "לזכור"] }]),
      self_check: twice(FULL.self_check),
    });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("aligns an English glossary term with the Hebrew ones, left to right only inside", () => {
    const summary = renderSummary(FULL);
    const term = within(summary).getByRole("rowheader", { name: "Idempotent" });
    expect(term).not.toHaveAttribute("dir");
    expect(within(term).getByText("Idempotent")).toHaveAttribute("dir", "ltr");
  });

  it("keeps a self-check answer hidden until its question is opened", async () => {
    const summary = renderSummary(FULL);
    const check = within(summary).getByRole("region", { name: "בדיקה עצמית" });
    const answer = within(check).getByText("קוד 422.");
    expect(answer).not.toBeVisible();
    expect(within(check).getByText("הצגת תשובה")).toBeInTheDocument();
    await userEvent.click(within(check).getByText("מה מחזיר שרת על שדה חסר?"));
    expect(answer).toBeVisible();
  });
});
