/// <reference lib="dom" />
/**
 * Visible states of the Ask page: a course with no lectures, a failed question sent again, and
 * the loader of a running question.
 */
import { expect, test } from "@playwright/test";
import { HTTP_METHOD } from "../src/config/constants";

const QUESTION = "מה ההבדל בין PATCH ל-PUT?";
/** A question the AI could not answer, as the job list returns it. */
const FAILED = {
  id: 1,
  kind: "ask_lecture",
  status: "failed",
  course_id: 1,
  attempt: 3,
  input: { question: QUESTION, lecture_id: null },
  result: null,
  error: "max attempts",
  created_at: "2026-12-08T10:00:00Z",
  finished_at: "2026-12-08T10:00:05Z",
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

test("a failed question is sent again with one click", async ({ page }) => {
  await page.route("**/api/jobs?*", (route) => route.fulfill({ json: [FAILED] }));
  await page.route("**/api/courses/1/ask", (route) => route.fulfill({ status: 202, json: FAILED }));
  await page.goto("/courses/1/ask");
  const sent = page.waitForRequest(
    (request) => request.method() === HTTP_METHOD.POST && request.url().endsWith("/ask"),
  );
  await page.getByRole("article").getByRole("button", { name: "נסו שוב" }).click();
  expect((await sent).postDataJSON()).toEqual({ question: QUESTION, lecture_id: null });
});

test("a running question shows its stage in words and keeps the loader moving", async ({
  page,
}) => {
  // The suite runs with reduced motion; this test checks the full motion, so it turns it back on.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const running = { ...FAILED, status: "running", attempt: 1, error: null, finished_at: null };
  const steps = [
    { type: "attempt_started", attempt: 1 },
    { type: "segments_retrieved", segments: 3, lectures: 2 },
    { type: "ai_request_sent", model: "test", mode: "lecture" },
  ];
  await page.route("**/api/jobs?*", (route) => route.fulfill({ json: [running] }));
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
