/**
 * Exams page: the notice that offline mode returns a fixed example, not the student's own exam.
 */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { ExamTemplateState } from "../src/api/types";
import { TEMPLATE } from "./examFixtures";
import { serveExams } from "./msw/exams";
import { renderRoute } from "./render";

const NOTICE = /דוגמה קבועה, שאינה מבוססת על הקובץ שהעליתם/;
const STATES: [string, ExamTemplateState][] = [
  ["before an extraction", { template: null, past_exam_count: 1 }],
  ["on an extracted draft", { template: { ...TEMPLATE, confirmed: false }, past_exam_count: 1 }],
  ["above the mock exams", { template: { ...TEMPLATE, confirmed: true }, past_exam_count: 1 }],
];

describe("Exams page offline notice", () => {
  it.each(STATES)("shows in offline mode %s", async (_name, state) => {
    serveExams(state);
    renderRoute("/courses/1/exams");
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
  });

  it("leaves when live AI is switched on", async () => {
    serveExams({ template: null, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    const toggle = await screen.findByRole("switch", { name: "AI חי" });
    await userEvent.click(toggle);
    expect(await screen.findByRole("switch", { name: "AI חי", checked: true })).toBeEnabled();
    expect(screen.queryByText(NOTICE)).toBeNull();
  });
});
