/// <reference lib="dom" />
/**
 * Full mock exam flow against the real 3-service offline stack (backend + AI_MODEL=test + Vite)
 * on the seeded Algorithms 1 demo course: generate, take exam, persist draft across reload,
 * submit, tick rubric to update score, save a part to practice, and fit desktop and phone widths.
 */
import { expect, type Page, test } from "@playwright/test";
import { openDemoSection } from "./demo";

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

/**
 * Assert the page has zero horizontal overflow at both desktop and phone widths.
 *
 * @param page Playwright page.
 */
async function expectNoOverflow(page: Page) {
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize(DESKTOP);
}

test("generates, runs, submits, self-grades and saves a mock exam on Algorithms 1 (demo)", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  await openDemoSection(page, "הכנה למבחן");
  await expect(page).toHaveURL(/\/courses\/\d+\/exams$/);

  await expect(page.getByRole("region", { name: "תבנית מאושרת" })).toBeVisible();
  await expectNoOverflow(page);

  // The seed holds one finished exam; generate another through the offline AI service.
  const examCards = page.getByRole("article");
  await expect(examCards.first()).toBeVisible();
  const before = await examCards.count();
  await page.getByRole("button", { name: "יצירת מבחן לדוגמה" }).click();
  await expect(examCards).toHaveCount(before + 1, { timeout: 30_000 });
  const examCard = examCards.first();
  await expectNoOverflow(page);

  // Start an attempt, enter an answer on question 1, and confirm draft survives reload.
  await examCard.getByRole("button", { name: "התחלת מבחן" }).click();
  await expect(page).toHaveURL(/\/courses\/\d+\/exams\/\d+\/attempts\/\d+$/);
  await expect(page.getByRole("timer", { name: "זמן שנותר" })).toBeVisible();

  const firstInput = page.getByRole("textbox", { name: "התשובה שלך" }).first();
  await expect(firstInput).toBeVisible();
  await firstInput.fill("42");
  await expectNoOverflow(page);

  await page.reload();
  await expect(page.getByRole("textbox", { name: "התשובה שלך" }).first()).toHaveValue("42");

  // Submit the exam and verify results render.
  await page.getByRole("button", { name: "הגשת המבחן" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "הגשה" }).click();

  const score = page.getByTestId("exam-score");
  await expect(score).toBeVisible();
  const scoreBefore = await score.textContent();

  // Tick a rubric item and confirm the score hero updates from the server.
  const rubricBox = page.getByRole("checkbox").first();
  await expect(rubricBox).toBeVisible();
  await rubricBox.check();
  await expect(score).not.toHaveText(scoreBefore ?? "");

  // Verify rewatch link targets a lecture segment and keeps LTR directionality.
  const rewatchLink = page.getByRole("link", { name: /צפייה בהרצאה/ }).first();
  await expect(rewatchLink).toBeVisible();
  await expect(rewatchLink).toHaveAttribute("dir", "ltr");
  await expect(rewatchLink).toHaveAttribute("href", /\?seg=\d+/);

  // Save a top-level part to Practice and confirm it flips to a saved badge + link.
  await page.getByRole("button", { name: "שמירה לתרגול" }).first().click();
  await expect(page.getByText("נשמר לתרגול").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "מעבר לתרגול" }).first()).toBeVisible();

  await expectNoOverflow(page);

  // Navigate back to the hub and confirm "latest result" appears immediately (no stale cache).
  await page.getByRole("link", { name: "חזרה למבחנים" }).click();
  await expect(page).toHaveURL(/\/courses\/\d+\/exams$/);
  await expect(examCard.getByRole("link", { name: "התוצאה האחרונה" })).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
