/**
 * Exams page: empty states, manual creation, editing, confirming, validation and delete.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { ExamTemplateState } from "../src/api/types";
import { TEMPLATE } from "./examFixtures";
import { serveExams } from "./msw/exams";
import { renderRoute } from "./render";

/** The status bar of the template. */
const statusBar = () => screen.findByRole("region", { name: "תבנית המבחן" });

/**
 * Replace the value of a labelled input.
 *
 * @param input The input.
 * @param value The new text.
 */
async function retype(input: HTMLElement, value: string) {
  await userEvent.clear(input);
  await userEvent.type(input, value);
}

describe("Exams page", () => {
  it("offers extraction when the course has past exams", async () => {
    serveExams({ template: null, past_exam_count: 2 });
    renderRoute("/courses/1/exams");
    expect(await screen.findByText(/בקורס יש שני מבחני עבר/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "חלץ תבנית ממבחני עבר" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "צור תבנית ידנית" })).toBeInTheDocument();
  });

  it("points to the materials page when there is no past exam", async () => {
    serveExams({ template: null, past_exam_count: 0 });
    renderRoute("/courses/1/exams");
    expect(await screen.findByRole("link", { name: "להעלאת מבחן עבר" })).toHaveAttribute(
      "href",
      "/courses/1/materials",
    );
    expect(screen.queryByRole("button", { name: "חלץ תבנית ממבחני עבר" })).toBeNull();
  });

  it("is linked from the course side column", async () => {
    serveExams({ template: null, past_exam_count: 0 });
    renderRoute("/courses/1");
    const side = await screen.findByRole("navigation", { name: "הקורס" });
    expect(within(side).getByRole("link", { name: "מבחנים לדוגמה" })).toHaveAttribute(
      "href",
      "/courses/1/exams",
    );
  });

  it("builds a template by hand and saves it as a draft", async () => {
    const state: ExamTemplateState = { template: null, past_exam_count: 0 };
    const calls = serveExams(state);
    renderRoute("/courses/1/exams");
    await userEvent.click(await screen.findByRole("button", { name: "צור תבנית ידנית" }));
    const bar = await statusBar();
    expect(within(bar).getByText("תבנית חדשה - עוד לא נשמרה")).toBeInTheDocument();
    const save = within(bar).getByRole("button", { name: "שמור שינויים" });
    expect(save).toBeDisabled();
    expect(screen.getByText("חסר נושא לשאלה.")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("נושא"), "תכנון דינמי");
    await userEvent.type(screen.getByLabelText("מה הסעיף בודק"), "חישוב טבלת תרמיל");
    await retype(screen.getByLabelText("תקרת ניקוד"), "10");
    expect(screen.getByTestId("template-total")).toHaveTextContent("10");
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);

    await waitFor(() => expect(calls.puts).toHaveLength(1));
    expect(calls.puts[0].confirm).toBe(false);
    expect(calls.puts[0].spec.questions[0]).toMatchObject({ id: "q1", topic: "תכנון דינמי" });
    expect(await screen.findByText("טיוטה - ממתין לאישור")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "אשר תבנית" })).toBeInTheDocument();
  });

  it("confirms a draft template", async () => {
    const calls = serveExams({
      template: { ...TEMPLATE, confirmed: false },
      past_exam_count: 1,
    });
    renderRoute("/courses/1/exams");
    await userEvent.click(await screen.findByRole("button", { name: "אשר תבנית" }));
    await waitFor(() => expect(calls.confirms).toBe(1));
    expect(await screen.findByText("מאושר לשימוש")).toBeInTheDocument();
    expect(screen.getByText("התבנית מאושרת ומוכנה ליצירת מבחן לדוגמה.")).toBeInTheDocument();
  });

  it("saves and confirms an edited template in one step", async () => {
    const calls = serveExams({ template: TEMPLATE, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    const q2 = await screen.findByRole("region", { name: "שאלה 2" });
    await retype(within(q2).getByLabelText("נושא"), "BFS");
    await userEvent.click(screen.getByRole("button", { name: "שמור ואשר" }));
    await waitFor(() => expect(calls.puts).toHaveLength(1));
    expect(calls.puts[0].confirm).toBe(true);
    expect(calls.puts[0].spec.questions[1].topic).toBe("BFS");
  });

  it("shows the facts of the template and its choose-k points", async () => {
    serveExams({ template: TEMPLATE, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    const bar = await statusBar();
    expect(within(bar).getByText("180 דק׳")).toBeInTheDocument();
    expect(within(bar).getByText("65 נק׳ בסך הכול")).toBeInTheDocument();
    expect(within(bar).getByText("תקרה 60 נק׳")).toBeInTheDocument();
    const q2 = screen.getByRole("region", { name: "שאלה 2" });
    expect(within(q2).getByText("35 נק׳")).toBeInTheDocument();
  });

  it("explains an invalid cap and sub-part sum and blocks saving", async () => {
    serveExams({ template: TEMPLATE, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    await retype(await screen.findByLabelText("תקרת ניקוד"), "70");
    expect(await screen.findByText("תקרת הניקוד (70) גבוהה מסך הנקודות (65).")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "שמור שינויים" })).toBeDisabled();

    const q1 = screen.getByRole("region", { name: "שאלה 1" });
    await retype(within(q1).getAllByLabelText("נקודות")[0], "25");
    expect(
      await within(q1).findByText("סעיף p1: סכום תתי-הסעיפים (20) שונה מניקוד הסעיף (25)."),
    ).toBeInTheDocument();
  });

  it("locks the final format to the chosen solver", async () => {
    serveExams({ template: TEMPLATE, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    const q1 = await screen.findByRole("region", { name: "שאלה 1" });
    const format = within(q1).getByRole("combobox", { name: "פורמט התוצאה" });
    expect(format).toBeDisabled();
    expect(format).toHaveValue("מספר");
    await userEvent.click(within(q1).getByRole("combobox", { name: "פותר אוטומטי" }));
    await userEvent.click(await screen.findByRole("option", { name: "Prim: סדר הוספת הצלעות" }));
    expect(format).toHaveValue("רשימת צלעות");
  });

  it("deletes the template after confirmation", async () => {
    const calls = serveExams({ template: TEMPLATE, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    await userEvent.click(await screen.findByRole("button", { name: "מחק תבנית" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    await waitFor(() => expect(calls.deletes).toBe(1));
    expect(await screen.findByText(/בקורס יש מבחן עבר אחד/)).toBeInTheDocument();
  });
});
