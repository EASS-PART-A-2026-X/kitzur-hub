/**
 * Formulas inside Hebrew text on the page: every summary block and a question's background text
 * box them, and a box never becomes a column of its flex row.
 */
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { LectureSummary } from "../src/api/types";
import { LectureSummaryView } from "../src/components/lecture/LectureSummaryView";
import { StimulusView } from "../src/components/practice/StimulusView";
import { ANALYSIS } from "./lectureAnalysisFixtures";
import { renderWithProviders } from "./render";

const FORMULA = "d(s, u) ≤ 1";
const TEXT = `לכל צומת ${FORMULA} תמיד`;

/**
 * The fixture's summary with the formula sentence in the blocks under test.
 *
 * @returns The summary.
 */
function formulaSummary(): LectureSummary {
  if (!ANALYSIS.summary) throw new Error("fixture has no summary");
  const [section] = ANALYSIS.summary.sections;
  return {
    ...ANALYSIS.summary,
    overview: TEXT,
    admin: [TEXT],
    lecturer_notes: [{ heading: TEXT, items: [TEXT] }],
    self_check: [{ question: TEXT, answer: TEXT }],
    sections: [{ ...section, title: TEXT, flow: { label: "", steps: [TEXT] } }],
  };
}

/** Render the summary. @returns Its region. */
function renderSummary() {
  renderWithProviders(
    <LectureSummaryView summary={formulaSummary()} onJump={vi.fn()} onAsk={vi.fn()} />,
  );
  return screen.getByRole("region", { name: "סיכום ההרצאה" });
}

describe("Formulas in the summary", () => {
  it.each([
    ["a flow step", ".kh-sum-step", 1],
    // The question, then the "show answer" cue.
    ["a self-check question", ".kh-sum-check summary", 2],
  ])("keeps %s one item of its flex row", (_name, selector, items) => {
    const row = renderSummary().querySelector(selector);
    expect(row?.childNodes).toHaveLength(items);
    expect(row?.firstChild).toHaveTextContent(TEXT);
    expect(row?.querySelector("bdi")).toHaveTextContent(FORMULA);
  });

  it.each([
    ["region", "בקצרה", 1],
    ["region", "מנהלות", 1],
    ["region", "הערות המרצה", 2],
    ["navigation", "מפת נושאים", 1],
  ])("boxes the formulas of the %s %s", (role, name, count) => {
    const block = within(renderSummary()).getByRole(role, { name });
    expect(within(block).getAllByText(FORMULA, { selector: "bdi" })).toHaveLength(count);
  });
});

describe("Formulas in a question's background", () => {
  it("boxes them in the title and the text", () => {
    renderWithProviders(
      <StimulusView stimulus={{ kind: "text", id: "t", title: TEXT, body: TEXT }} />,
    );
    expect(screen.getAllByText(FORMULA, { selector: "bdi" })).toHaveLength(2);
  });
});
