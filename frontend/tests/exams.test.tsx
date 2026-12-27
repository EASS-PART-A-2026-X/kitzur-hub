/**
 * Exams page: empty states, manual creation, editing, confirming, validation and delete.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ExamTemplateState } from "../src/api/types";
import he from "../src/i18n/locales/he";
import { newTemplate } from "../src/lib/templateEditor";
import { TEMPLATE } from "./examFixtures";
import { MOCK_EXAM_SUMMARY } from "./mockExamFixtures";
import { serveExams } from "./msw/exams";
import { renderRoute } from "./render";

/** The status bar of the template. */
const statusBar = () => screen.findByRole("region", { name: "תבנית המבחן" });

/** Expand the collapsed editor of a confirmed template. */
const openEditor = async () =>
  userEvent.click(await screen.findByRole("button", { name: "עריכת התבנית" }));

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
  it.each([
    { name: "missing", template: null },
    { name: "unconfirmed", template: { ...TEMPLATE, confirmed: false } },
  ])("keeps the generated exams reachable while the template is $name", async ({ template }) => {
    serveExams(
      { template, past_exam_count: 1 },
      [],
      [{ ...MOCK_EXAM_SUMMARY, active_attempt_id: 91 }],
    );
    renderRoute("/courses/1/exams");
    const card = await screen.findByRole("article", { name: MOCK_EXAM_SUMMARY.title });
    expect(within(card).getByRole("link", { name: "המשך המבחן" })).toBeInTheDocument();
  });

  it("asks before closing the editor with unsaved edits", async () => {
    serveExams({ template: TEMPLATE, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    await openEditor();
    await retype(await screen.findByLabelText("תקרת ניקוד"), "55");
    await userEvent.click(screen.getByRole("button", { name: "סגירת העריכה" }));
    const dialog = await screen.findByRole("dialog", { name: he.forms.discard.title });
    await userEvent.click(
      within(dialog).getByRole("button", { name: he.forms.discard.keepEditing }),
    );
    expect(screen.getByLabelText("תקרת ניקוד")).toHaveValue("55");

    await userEvent.click(screen.getByRole("button", { name: "סגירת העריכה" }));
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: he.forms.discard.discard,
      }),
    );
    await waitFor(() => expect(screen.queryByLabelText("תקרת ניקוד")).toBeNull());
  });

  it("asks before the side menu leaves the page with unsaved edits", async () => {
    serveExams({ template: TEMPLATE, past_exam_count: 1 });
    const { router } = renderRoute("/courses/1/exams");
    await openEditor();
    await retype(await screen.findByLabelText("תקרת ניקוד"), "55");
    await userEvent.click(screen.getByRole("link", { name: "תרגול" }));
    const dialog = await screen.findByRole("dialog", { name: he.forms.discard.title });
    await userEvent.click(
      within(dialog).getByRole("button", { name: he.forms.discard.keepEditing }),
    );
    expect(router.state.location.pathname).toBe("/courses/1/exams");
    expect(screen.getByLabelText("תקרת ניקוד")).toHaveValue("55");

    await userEvent.click(screen.getByRole("link", { name: "תרגול" }));
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: he.forms.discard.discard,
      }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe("/courses/1/practice"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks before cancelling a new template with unsaved edits", async () => {
    serveExams({ template: null, past_exam_count: 0 });
    renderRoute("/courses/1/exams");
    await userEvent.click(await screen.findByRole("button", { name: he.exams.createManual }));
    await retype(await screen.findByLabelText("תקרת ניקוד"), "55");
    await userEvent.click(screen.getByRole("button", { name: he.common.cancel }));
    const dialog = await screen.findByRole("dialog", { name: he.forms.discard.title });
    expect(screen.getByLabelText("תקרת ניקוד")).toHaveValue("55");

    await userEvent.click(within(dialog).getByRole("button", { name: he.forms.discard.discard }));
    await waitFor(() => expect(screen.queryByLabelText("תקרת ניקוד")).toBeNull());
  });

  it("shows point sums without float noise", async () => {
    const [question] = newTemplate().questions;
    const parts = ["p1", "p2", "p3"].map((id) => ({ ...question.parts[0], id, points: 3.3 }));
    const spec = { ...TEMPLATE.spec, cap_points: 50, questions: [{ ...question, parts }] };
    serveExams({ template: { ...TEMPLATE, spec, confirmed: false }, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    const bar = await statusBar();
    expect(within(bar).getByText("9.9 נק׳ בסך הכול")).toBeInTheDocument();
    expect(screen.getByTestId("template-total")).toHaveTextContent(/^9\.9$/);
    expect(screen.getByText("תקרת הניקוד (50) גבוהה מסך הנקודות (9.9).")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("9.89");
  });

  it("offers extraction when the course has past exams", async () => {
    serveExams({ template: null, past_exam_count: 2 });
    renderRoute("/courses/1/exams");
    expect(await screen.findByText(/בקורס יש שני מבחני עבר/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "חילוץ תבנית ממבחני העבר" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "בניית תבנית ידנית" })).toBeInTheDocument();
  });

  it("points to the materials page when there is no past exam", async () => {
    serveExams({ template: null, past_exam_count: 0 });
    renderRoute("/courses/1/exams");
    expect(await screen.findByRole("link", { name: "העלאת מבחן עבר" })).toHaveAttribute(
      "href",
      "/courses/1/materials",
    );
    expect(screen.queryByRole("button", { name: "חילוץ תבנית ממבחני העבר" })).toBeNull();
  });

  it("is linked from the course side column", async () => {
    serveExams({ template: null, past_exam_count: 0 });
    renderRoute("/courses/1");
    const side = await screen.findByRole("navigation", { name: "הקורס" });
    expect(within(side).getByRole("link", { name: "הכנה למבחן" })).toHaveAttribute(
      "href",
      "/courses/1/exams",
    );
  });

  it("builds a template by hand and saves it as a draft", async () => {
    const state: ExamTemplateState = { template: null, past_exam_count: 0 };
    const calls = serveExams(state);
    renderRoute("/courses/1/exams");
    await userEvent.click(await screen.findByRole("button", { name: "בניית תבנית ידנית" }));
    const bar = await statusBar();
    expect(within(bar).getByText("תבנית חדשה, עוד לא נשמרה")).toBeInTheDocument();
    const save = within(bar).getByRole("button", { name: "שמירת השינויים" });
    expect(save).toBeEnabled();

    await userEvent.type(screen.getByLabelText("נושא"), "תכנון דינמי");
    await userEvent.type(screen.getByLabelText("מה הסעיף בודק"), "חישוב טבלת תרמיל");
    expect(screen.getByTestId("template-total")).toHaveTextContent("10");
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);

    await waitFor(() => expect(calls.puts).toHaveLength(1));
    expect(calls.puts[0].confirm).toBe(false);
    expect(calls.puts[0].spec.questions[0]).toMatchObject({ id: "q1", topic: "תכנון דינמי" });
    expect(await screen.findByText("טיוטה, מחכה לאישור")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "אישור התבנית" })).toBeInTheDocument();
  });

  it("confirms a draft template", async () => {
    const calls = serveExams({
      template: { ...TEMPLATE, confirmed: false },
      past_exam_count: 1,
    });
    renderRoute("/courses/1/exams");
    await userEvent.click(await screen.findByRole("button", { name: "אישור התבנית" }));
    await waitFor(() => expect(calls.confirms).toBe(1));
    expect(await screen.findByText("מאושרת")).toBeInTheDocument();
    expect(screen.getByText("התבנית מאושרת, אפשר ליצור מבחן לדוגמה.")).toBeInTheDocument();
  });

  it("saves and confirms an edited template in one step", async () => {
    const calls = serveExams({ template: TEMPLATE, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    await openEditor();
    const q2 = await screen.findByRole("region", { name: "שאלה 2" });
    await userEvent.click(within(q2).getByRole("button", { name: /^שאלה 2/ }));
    await retype(within(q2).getByLabelText("נושא"), "BFS");
    await userEvent.click(screen.getByRole("button", { name: "שמירה ואישור" }));
    await waitFor(() => expect(calls.puts).toHaveLength(1));
    expect(calls.puts[0].confirm).toBe(true);
    expect(calls.puts[0].spec.questions[1].topic).toBe("BFS");
  });

  it("shows the facts of the template and its choose-k points", async () => {
    serveExams({ template: TEMPLATE, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    await openEditor();
    const bar = await statusBar();
    expect(within(bar).getByText("180 דק׳")).toBeInTheDocument();
    expect(within(bar).getByText("65 נק׳ בסך הכול")).toBeInTheDocument();
    expect(within(bar).getByText("תקרה 60 נק׳")).toBeInTheDocument();
    const q2 = screen.getByRole("region", { name: "שאלה 2" });
    expect(within(q2).getByText("35 נק׳")).toBeInTheDocument();
  });

  it("explains an invalid cap and sub-part sum next to disabled Save", async () => {
    serveExams({ template: TEMPLATE, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    await openEditor();
    await retype(await screen.findByLabelText("תקרת ניקוד"), "80");
    expect(await screen.findByText("תקרת הניקוד (80) גבוהה מסך הנקודות (65).")).toBeInTheDocument();
    const bar = await statusBar();
    const save = within(bar).getByRole("button", { name: "שמירת השינויים" });
    expect(save).toBeDisabled();
    expect(within(bar).getByRole("status")).toHaveTextContent(
      "לא ניתן לשמור: תקרת הניקוד (80) גבוהה מסך הנקודות (65).",
    );

    const q1 = screen.getByRole("region", { name: "שאלה 1" });
    await userEvent.click(within(q1).getByRole("button", { name: /^שאלה 1/ }));
    await retype(within(q1).getAllByLabelText("נקודות")[0], "25");
    expect(
      await within(q1).findByText("סעיף p1: סכום תתי-הסעיפים (20) שונה מניקוד הסעיף (25)."),
    ).toBeInTheDocument();
    expect(within(bar).getByRole("status")).toHaveTextContent(/לא ניתן לשמור: יש 2 בעיות לתיקון/);
  });

  it("collapses valid questions to one line, opens one at a time, and keeps invalid questions open", async () => {
    serveExams({ template: TEMPLATE, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    await openEditor();

    const q1 = await screen.findByRole("region", { name: "שאלה 1" });
    const q2 = screen.getByRole("region", { name: "שאלה 2" });
    expect(within(q1).queryByLabelText("נושא")).toBeNull();
    expect(within(q2).queryByLabelText("נושא")).toBeNull();
    expect(within(q2).getByText("בחירה 2 מתוך 3")).toBeInTheDocument();

    // Opening Q1 expands it; opening Q2 collapses Q1 (one at a time).
    await userEvent.click(within(q1).getByRole("button", { name: /^שאלה 1/ }));
    expect(within(q1).getByLabelText("נושא")).toBeInTheDocument();
    await userEvent.click(within(q2).getByRole("button", { name: /^שאלה 2/ }));
    expect(within(q1).queryByLabelText("נושא")).toBeNull();
    expect(within(q2).getByLabelText("נושא")).toBeInTheDocument();

    // Making Q2 invalid keeps Q2 open even when opening Q1.
    await userEvent.clear(within(q2).getByLabelText("נושא"));
    await userEvent.tab();
    expect(within(q2).getByRole("button", { name: /^שאלה 2/ })).toBeDisabled();
    await userEvent.click(within(q1).getByRole("button", { name: /^שאלה 1/ }));
    expect(within(q1).getByLabelText("נושא")).toBeInTheDocument();
    expect(within(q2).getByLabelText("נושא")).toBeInTheDocument();
  });

  it("locks the final format to the chosen solver", async () => {
    serveExams({ template: TEMPLATE, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    await openEditor();
    const q1 = await screen.findByRole("region", { name: "שאלה 1" });
    await userEvent.click(within(q1).getByRole("button", { name: /^שאלה 1/ }));
    const format = within(q1).getByRole("combobox", { name: "פורמט התשובה" });
    expect(format).toBeDisabled();
    expect(format).toHaveValue("מספר");
    await userEvent.click(within(q1).getByRole("combobox", { name: "פותר אוטומטי" }));
    await userEvent.click(await screen.findByRole("option", { name: "Prim: סדר הוספת הצלעות" }));
    expect(format).toHaveValue("רשימת צלעות");
  });

  it("deletes the template after confirmation", async () => {
    const calls = serveExams({ template: TEMPLATE, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    await openEditor();
    await userEvent.click(await screen.findByRole("button", { name: "מחיקת התבנית" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    await waitFor(() => expect(calls.deletes).toBe(1));
    expect(await screen.findByText(/בקורס יש מבחן עבר אחד/)).toBeInTheDocument();
  });

  it("starts the rules over cleanly when changes are discarded", async () => {
    const errors = vi.spyOn(console, "error");
    try {
      serveExams({ template: TEMPLATE, past_exam_count: 1 });
      renderRoute("/courses/1/exams");
      await openEditor();
      await userEvent.click(await screen.findByRole("button", { name: "הסרת הנחיה 1" }));
      await userEvent.click(screen.getByRole("button", { name: "ביטול השינויים" }));
      expect(screen.getByLabelText("הנחיה 1")).toHaveValue("אסור חומר עזר");
      await userEvent.click(screen.getByRole("button", { name: "הוספת הנחיה" }));
      await userEvent.type(screen.getByLabelText("הנחיה 2"), "מחשבון מותר");
      expect(screen.getByLabelText("הנחיה 1")).toHaveValue("אסור חומר עזר");
      expect(screen.getByLabelText("הנחיה 2")).toHaveValue("מחשבון מותר");
      const keyWarnings = errors.mock.calls.filter((call) => String(call[0]).includes("key"));
      expect(keyWarnings).toEqual([]);
    } finally {
      errors.mockRestore();
    }
  });

  it("never shows NaN when number fields are cleared", async () => {
    serveExams({ template: TEMPLATE, past_exam_count: 1 });
    renderRoute("/courses/1/exams");
    await openEditor();
    await userEvent.clear(await screen.findByLabelText("משך המבחן (דקות)"));
    await userEvent.clear(screen.getByLabelText("תקרת ניקוד"));
    const q1 = screen.getByRole("region", { name: "שאלה 1" });
    await userEvent.click(within(q1).getByRole("button", { name: /^שאלה 1/ }));
    for (const input of within(q1).getAllByLabelText("נקודות")) await userEvent.clear(input);
    const q2 = screen.getByRole("region", { name: "שאלה 2" });
    await userEvent.click(within(q2).getByRole("button", { name: /^שאלה 2/ }));
    await userEvent.clear(within(q2).getByLabelText("על כמה סעיפים עונים"));
    expect(await screen.findByText("תקרת הניקוד צריכה להיות גדולה מאפס.")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("NaN");
  });

  it("returns to the empty state after a manual template is saved and deleted", async () => {
    const state: ExamTemplateState = { template: null, past_exam_count: 0 };
    const calls = serveExams(state);
    renderRoute("/courses/1/exams");
    await userEvent.click(await screen.findByRole("button", { name: "בניית תבנית ידנית" }));
    await userEvent.type(screen.getByLabelText("נושא"), "תכנון דינמי");
    await userEvent.type(screen.getByLabelText("מה הסעיף בודק"), "חישוב טבלת תרמיל");
    await userEvent.click(screen.getByRole("button", { name: "שמירת השינויים" }));
    await waitFor(() => expect(calls.puts).toHaveLength(1));

    await userEvent.click(await screen.findByRole("button", { name: "מחיקת התבנית" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    await waitFor(() => expect(calls.deletes).toBe(1));
    expect(await screen.findByRole("button", { name: "בניית תבנית ידנית" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "תבנית המבחן" })).toBeNull();
  });

  it("offers choose-k only with two parts, and drops it when a part goes", async () => {
    serveExams({ template: null, past_exam_count: 0 });
    renderRoute("/courses/1/exams");
    await userEvent.click(await screen.findByRole("button", { name: "בניית תבנית ידנית" }));
    const q1 = screen.getByRole("region", { name: "שאלה 1" });
    expect(within(q1).getByRole("radio", { name: "בחירה" })).toBeDisabled();

    await userEvent.click(within(q1).getByRole("button", { name: "הוספת סעיף" }));
    await userEvent.click(within(q1).getByRole("radio", { name: "בחירה" }));
    expect(within(q1).getByLabelText("על כמה סעיפים עונים")).toHaveValue("1");
    await userEvent.click(within(q1).getByRole("button", { name: "הסרת סעיף 2" }));
    expect(within(q1).getByRole("radio", { name: "כל הסעיפים" })).toBeChecked();
    expect(within(q1).queryByLabelText("על כמה סעיפים עונים")).toBeNull();
    expect(within(q1).getByRole("radio", { name: "בחירה" })).toBeDisabled();
  });
});
