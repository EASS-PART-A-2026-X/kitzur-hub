/// <reference lib="dom" />
/**
 * Visible states of the exams section in a real browser: refused answers, each part beside its own
 * data, the pinned template save bar, and the exam hint boxes.
 */
import { expect, type Page, test } from "@playwright/test";
import { ensureReviewAnalyzed, openDemoSection } from "./demo";

const ANSWER = "התשובה שלכם";

// Two tests below open the same seeded exam's draft attempt, so this file stays serial.
test.describe.configure({ mode: "serial" });

/**
 * Start an attempt on the demo course's exam.
 *
 * @param page Playwright page.
 */
async function startExam(page: Page) {
  await openDemoSection(page, "הכנה למבחן");
  const card = page.getByRole("article").last();
  await card.getByRole("link", { name: /^(התחלת מבחן|המשך המבחן)$/ }).click();
  const start = page.getByRole("button", { name: "התחלת המבחן והפעלת השעון" });
  const timer = page.getByRole("timer", { name: "זמן שנותר" });
  await expect(start.or(timer)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(timer).toBeVisible();
}

test("a refused submit brings every unreadable answer into view", async ({ page }) => {
  await startExam(page);
  await page.getByRole("button", { name: /^שאלה 1/ }).click();
  const answers = page.getByRole("textbox", { name: ANSWER });
  await answers.nth(0).fill("abc");
  await answers.nth(1).fill("x-y--");
  await page.getByRole("button", { name: /^שאלה 4/ }).click();
  await page.getByRole("button", { name: "הגשת המבחן" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "הגשה" }).click();

  await expect(page.getByRole("alert")).toBeInViewport();
  await expect(answers.nth(0)).toBeFocused();
  await expect(answers.nth(0)).toBeInViewport();
  await expect(page.locator('[aria-invalid="true"]')).toHaveCount(2);
});

test("an exam part stands beside its own data", async ({ page }) => {
  await startExam(page);
  await page.getByRole("button", { name: /^שאלה 4/ }).click();
  const row = page.locator(".kh-exam-part-row").last();
  const data = await row.locator(".kh-exam-part-data").boundingBox();
  const part = await row.locator(".kh-exam-part-wrap").boundingBox();
  if (!data || !part) throw new Error("The part or its data is not on screen.");
  expect(Math.abs(data.y - part.y)).toBeLessThanOrEqual(1);
  expect(data.x).toBeGreaterThanOrEqual(part.x + part.width);
});

test("the template save bar stays on screen while there are changes", async ({ page }) => {
  await openDemoSection(page, "הכנה למבחן");
  await page.getByRole("button", { name: "עריכת התבנית" }).click();
  await page.getByLabel("הנחיה 1", { exact: true }).fill("הנחיה חדשה");
  await page.getByRole("button", { name: /^שאלה 4/ }).click();
  await page.getByRole("button", { name: "הוספת שאלה" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "שמירת השינויים" })).toBeInViewport();
});

test("exam hint boxes are even, show their choice and lead back from an empty filter", async ({
  page,
}) => {
  await ensureReviewAnalyzed(page);
  await openDemoSection(page, "הכנה למבחן");
  const radar = page.getByRole("region", { name: "רמזים למבחן" });
  const boxes = radar.getByRole("list", { name: "משקל הנושאים" }).getByRole("button");
  await expect(boxes).toHaveCount(3);
  const sizes = await boxes.evaluateAll((all) =>
    all.map((box) => `${box.clientWidth}x${box.clientHeight}`),
  );
  expect(new Set(sizes).size).toBe(1);

  const graphs = boxes.filter({ hasText: "שאלות גרפים ואלגוריתמים חמדניים" });
  const idle = await graphs.evaluate((box) => getComputedStyle(box).backgroundColor);
  await graphs.click();
  await expect(graphs).toHaveAttribute("aria-pressed", "true");
  await expect(graphs).not.toHaveCSS("background-color", idle);

  // The graph question was asked by a student, so no common mistake is left under it.
  await radar.getByRole("button", { name: /^טעות נפוצה/ }).click();
  await expect(radar.getByText(/אין רמזים שמתאימים לסינון הזה/)).toBeVisible();
  await radar.getByRole("button", { name: "הצגת כל הרמזים" }).click();
  await expect(radar.getByRole("button", { name: /^הכל/ })).toBeFocused();
  await expect(radar.getByRole("list", { name: "רמזים מההרצאות" })).toBeVisible();
});

test("exam hint filters are 44px targets on a phone", async ({ page }) => {
  await ensureReviewAnalyzed(page);
  await openDemoSection(page, "הכנה למבחן");
  await page.setViewportSize({ width: 390, height: 844 });
  const radar = page.getByRole("region", { name: "רמזים למבחן" });
  const targets = radar.locator(".kh-hint-pill, .kh-topic-box");
  await expect(targets.first()).toBeVisible();
  const heights = await targets.evaluateAll((all) =>
    all.map((target) => target.getBoundingClientRect().height),
  );
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
});
