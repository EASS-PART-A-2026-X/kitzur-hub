/**
 * A rich question card: every stimulus kind, the choose-k hint, sub-parts, every answer type,
 * the answers it sends, the rubric ticks it saves after, and how a graded attempt reads.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { STIMULUS_KIND } from "../src/api/generated";
import type { AttemptResult, GradingProblem, PracticeQuestion } from "../src/api/types";
import { QuestionCard } from "../src/components/practice/QuestionCard";
import { RICH_Q, RICH_RESULT, RICH_SUBMITTED } from "./practiceFixtures";
import { renderWithProviders } from "./render";

/** The rich question's formula source. */
const RICH_MATH = String.raw`\frac{a}{b}`;

/**
 * Render a question card with spies for every handler.
 *
 * @param result The graded attempt, or null before checking.
 * @param problem A grading problem to show, or null.
 * @param question The question (the rich one by default).
 * @returns The spies and the render result.
 */
function renderRich(
  result: AttemptResult | null = null,
  problem: GradingProblem | null = null,
  question: PracticeQuestion = RICH_Q,
) {
  const onSubmit = vi.fn();
  const onSaveTicks = vi.fn();
  const view = renderWithProviders(
    <QuestionCard
      question={question}
      result={result}
      sending={false}
      savingTicks={false}
      problem={problem}
      onSubmit={onSubmit}
      onSaveTicks={onSaveTicks}
      onEdit={vi.fn()}
    />,
  );
  return { onSubmit, onSaveTicks, ...view };
}

describe("QuestionCard stimuli", () => {
  it("draws the text, table, graph, string and formula", () => {
    const { container } = renderRich();
    expect(screen.getByText("רשת של ארבע ערים.")).toBeInTheDocument();

    const table = screen.getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "משקל" })).toBeInTheDocument();
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(screen.getByText("W = 7")).toBeInTheDocument();

    const graph = screen.getByRole("img", { name: "הגרף G: גרף עם 3 קודקודים ו-2 צלעות" });
    expect(graph.querySelector("marker")).not.toBeNull();
    expect(graph.querySelector('[data-edge="A-B"]')).toHaveTextContent("X");
    expect(graph.querySelector('[data-edge="B-C"]')).toHaveTextContent("4");
    expect(graph.querySelectorAll("circle")).toHaveLength(3);

    const cells = container.querySelectorAll(".kh-string-cell");
    expect(cells).toHaveLength(4);
    expect(cells[3]).toHaveTextContent("3b");

    const formula = container.querySelector(".kh-math");
    expect(formula).toHaveAttribute("data-latex", RICH_MATH);
    expect(formula?.querySelector(".katex")).toBeInstanceOf(HTMLElement);
    expect(formula).toHaveAttribute("dir", "ltr");
  });

  it("draws an undirected graph without arrowheads", () => {
    const undirected = RICH_Q.stimuli.map((stimulus) =>
      stimulus.kind === STIMULUS_KIND.GRAPH ? { ...stimulus, directed: false } : stimulus,
    );
    renderRich(null, null, { ...RICH_Q, stimuli: undirected });
    expect(screen.getByRole("img", { name: /הגרף G/ }).querySelector("marker")).toBeNull();
  });
});

describe("QuestionCard parts", () => {
  it("shows the choose-k hint, the parts and the sub-parts", () => {
    renderRich();
    expect(screen.getByText("בחרו 2 מתוך 3 הסעיפים")).toBeInTheDocument();
    const container = screen.getByRole("region", { name: "סעיף ב" });
    expect(within(container).getByRole("region", { name: "סעיף 1" })).toBeInTheDocument();
    expect(within(container).getByRole("region", { name: "סעיף 2" })).toBeInTheDocument();
    expect(screen.getByText("צלעות כמו A-B, C-D או (A,B) (C,D)")).toBeInTheDocument();
    expect(screen.getByText("מספר, למשל 42 או 3.5")).toBeInTheDocument();
  });

  it("sends only the answered choice and final parts, and hides every solution", async () => {
    const { onSubmit } = renderRich();
    expect(screen.queryByText("לפי תכונת החתך.")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByText(/פתרו על דף/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "O(nW)" }));
    const [edges, number] = screen.getAllByRole("textbox", { name: "התשובה שלך" });
    await userEvent.type(edges, "  A-B, B-C ");
    expect(number).toHaveValue("");
    await userEvent.click(screen.getByRole("button", { name: "בדיקה" }));
    expect(onSubmit).toHaveBeenCalledWith([
      { answer_type: "choice", part_id: "a", chosen_index: 1 },
      { answer_type: "final", part_id: "b1", value: "A-B, B-C" },
    ]);
  });

  it("checks a question of rubric parts only with no answers", async () => {
    const rubricOnly = { ...RICH_Q, choose_k: null, parts: [RICH_Q.parts[1]] };
    const { onSubmit } = renderRich(null, null, {
      ...rubricOnly,
      parts: [{ ...RICH_Q.parts[1], sub_parts: RICH_Q.parts[1].sub_parts?.slice(1) }],
    });
    await userEvent.click(screen.getByRole("button", { name: "בדיקה" }));
    expect(onSubmit).toHaveBeenCalledWith([]);
  });

  it("after checking, shows the model solution and saves the ticks", async () => {
    const { onSaveTicks } = renderRich(RICH_SUBMITTED);
    expect(screen.getByText("לפי תכונת החתך.")).toBeInTheDocument();
    expect(screen.getByText("סימנתם 0 מתוך 4 נק׳")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /הצלע הקלה ביותר/ }));
    expect(screen.getByText("סימנתם 3 מתוך 4 נק׳")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "שמירת הסימון" }));
    expect(onSaveTicks).toHaveBeenCalledWith([
      { answer_type: "rubric", part_id: "b2", ticked: ["light"] },
    ]);
  });

  it("shows a grading problem under the part it belongs to", () => {
    renderRich(null, { code: "edge_invalid", part_id: "b1", message: "Part 'b1' expects edges" });
    const part = screen.getByRole("region", { name: "סעיף 1" });
    expect(within(part).getByText(/לא הצלחנו לקרוא את הצלעות/)).toBeInTheDocument();
    const other = screen.getByRole("region", { name: "סעיף ג" });
    expect(within(other).queryByText(/לא הצלחנו/)).not.toBeInTheDocument();
  });

  it("shows the score, the revealed keys and a part that did not count", () => {
    renderRich(RICH_RESULT);
    expect(screen.getByText("קיבלתם 13 מתוך 20 נקודות.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "בדיקה" })).not.toBeInTheDocument();
    expect(screen.getByText("טבלה בגודל n על W.")).toBeInTheDocument();
    expect(screen.getByText("A-B, B-C")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
    const counted = screen.getByRole("region", { name: "סעיף ג" });
    expect(within(counted).getByText(/לא נספר/)).toBeInTheDocument();
    const choice = screen.getByRole("region", { name: "סעיף א" });
    expect(within(choice).getByText(/^נכון ·/)).toBeInTheDocument();
    expect(within(choice).getByRole("button", { name: /O\(nW\)/ })).toBeDisabled();
    expect(within(choice).getByText("נכון", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /הצלע הקלה ביותר/ })).toBeChecked();
    expect(screen.queryByRole("button", { name: "שמירת הסימון" })).not.toBeInTheDocument();
  });
});
