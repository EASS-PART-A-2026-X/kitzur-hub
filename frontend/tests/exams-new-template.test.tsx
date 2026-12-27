/**
 * Building an exam template by hand: nothing is marked as wrong before the student had a chance to
 * fill it, Save explains what is missing, and the cap follows the points.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { serveExams } from "./msw/exams";
import { renderRoute } from "./render";

const CSS = readFileSync(resolve(import.meta.dirname, "../src/app/exam-parts.css"), "utf8");
const NO_TOPIC = "לשאלה חסר נושא.";
const NO_PATTERN = "סעיף 1: חסר תיאור של מה שהסעיף בודק.";

/** Open a new template by hand. */
async function startTemplate() {
  const calls = serveExams({ template: null, past_exam_count: 0 });
  renderRoute("/courses/1/exams");
  await userEvent.click(await screen.findByRole("button", { name: "בניית תבנית ידנית" }));
  return calls;
}

describe("New exam template", () => {
  it("starts open and without a single error", async () => {
    await startTemplate();
    expect(screen.getByLabelText("נושא")).toBeInTheDocument();
    expect(screen.queryByText(NO_TOPIC)).toBeNull();
    expect(screen.queryByText(NO_PATTERN)).toBeNull();
    expect(screen.queryByText(/לא ניתן לשמור/)).toBeNull();
    expect(screen.queryByText(/תקרת הניקוד/)).toBeNull();
  });

  it("marks only the empty field that was left", async () => {
    await startTemplate();
    await userEvent.click(screen.getByLabelText("נושא"));
    await userEvent.tab();
    expect(screen.getByText(NO_TOPIC)).toBeInTheDocument();
    expect(screen.getByLabelText("נושא")).toBeInvalid();
    expect(screen.queryByText(NO_PATTERN)).toBeNull();
  });

  it("shows everything missing on Save, and goes to the first field", async () => {
    const calls = await startTemplate();
    await userEvent.click(screen.getByRole("button", { name: "שמירת השינויים" }));
    expect(screen.getByText(NO_TOPIC)).toBeInTheDocument();
    expect(screen.getByText(NO_PATTERN)).toBeInTheDocument();
    expect(screen.getByText(/לא ניתן לשמור: יש 2 בעיות לתיקון/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("נושא")).toHaveFocus());
    expect(calls.puts).toHaveLength(0);
  });

  it("moves the cap with the points until the student sets it", async () => {
    await startTemplate();
    const cap = screen.getByLabelText("תקרת ניקוד");
    expect(cap).toHaveValue("10");
    await userEvent.click(screen.getByRole("button", { name: "הוספת סעיף" }));
    expect(cap).toHaveValue("20");
    await userEvent.clear(cap);
    await userEvent.type(cap, "15");
    await userEvent.click(screen.getByRole("button", { name: "הוספת סעיף" }));
    expect(cap).toHaveValue("15");
  });

  it("pins the bar with Save while there is something to save", async () => {
    await startTemplate();
    const bar = await screen.findByRole("region", { name: "תבנית המבחן" });
    expect(bar).toHaveAttribute("data-unsaved");
    expect(within(bar).getByRole("button", { name: "שמירת השינויים" })).toBeInTheDocument();
    expect(CSS).toMatch(/\.kh-template-status\[data-unsaved\] \{\s*position: sticky;/);
  });
});
