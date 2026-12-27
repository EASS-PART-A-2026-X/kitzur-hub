/// <reference lib="dom" />
/**
 * Visible states of the Ask page: a course with no lectures and the loader of a running question.
 */
import { expect, test } from "@playwright/test";

const QUESTION = "מה ההבדל בין PATCH ל-PUT?";
/** A question the AI is answering, as the job list returns it. */
const RUNNING = {
  id: 1,
  kind: "ask_lecture",
  status: "running",
  course_id: 1,
  attempt: 1,
  input: { question: QUESTION, lecture_id: null },
  result: null,
  error: null,
  created_at: "2026-12-08T10:00:00Z",
  finished_at: null,
};

test("a course with no lectures says so, offers to add one and still answers", async ({ page }) => {
  const created = await page.request.post("/api/courses", {
    data: { name: "קורס בלי הרצאות", code: `ASK-${Date.now()}`, semester: "א" },
  });
  const { id } = await created.json();
  await page.goto(`/courses/${id}/ask`);
  await expect(page.getByText(/עדיין אין הרצאות בקורס/)).toBeVisible();
  await page.getByRole("textbox", { name: "השאלה שלכם" }).fill(QUESTION);
  await page.getByRole("button", { name: "שליחה" }).click();
  await expect(page.getByText("לא היו הרצאות לחפש בהן")).toBeVisible();
  await page.getByRole("button", { name: "הוספת הרצאה" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("a running question shows its stage in words and keeps the loader moving", async ({
  page,
}) => {
  // The suite runs with reduced motion; this test checks the full motion, so it turns it back on.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const steps = [
    { type: "attempt_started", attempt: 1 },
    { type: "segments_retrieved", segments: 3, lectures: 2 },
    { type: "ai_request_sent", model: "test", mode: "lecture" },
  ];
  await page.route("**/api/jobs?*", (route) => route.fulfill({ json: [RUNNING] }));
  await page.route("**/api/jobs/*/events", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: steps
        .map((step) => `event: ${step.type}\ndata: ${JSON.stringify({ data: step })}\n\n`)
        .join(""),
    }),
  );
  await page.goto("/courses/1/ask");
  await expect(page.getByText("חושבים על התשובה")).toBeVisible();
  await expect(page.getByText("מצאנו 3 קטעים שקשורים לשאלה.")).toBeVisible();
  const stages = page.getByRole("list", { name: "שלבי הכנת התשובה" }).getByRole("listitem");
  await expect(stages).toHaveText(["חיפוש", "חשיבה", "כתיבה"]);
  await expect(stages.nth(1)).toHaveAttribute("aria-current", "step");
  const animation = await stages
    .nth(1)
    .locator(".kh-ask-stage-bar")
    .evaluate((bar) => getComputedStyle(bar, "::after").animationName);
  expect(animation).toBe("kh-ask-sweep");
});
