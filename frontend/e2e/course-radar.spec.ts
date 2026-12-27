/**
 * The course-wide exam radar and lecture-grounded practice on the seeded Algorithms 1 course, once
 * its review lecture is analyzed: topic boxes and hint kinds filter the flagged moments, a
 * timestamp opens the lecture at that moment, and a generated practice card says it came from
 * the lecture and links back to it once checked.
 */
import { expect, type Page, test } from "@playwright/test";
import { ensureReviewAnalyzed, openDemoSection, openReviewCards, REVIEW_LECTURE } from "./demo";

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
/** Exam hints in the review lecture, the only analyzed lecture of the course. */
const HITS = 3;

/**
 * Assert the page has zero horizontal overflow at phone width, then return to desktop.
 *
 * @param page Playwright page.
 */
async function expectNoPhoneOverflow(page: Page) {
  await page.setViewportSize(PHONE);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.setViewportSize(DESKTOP);
}

test("the exams page radar filters by topic and opens the lecture moment", async ({ page }) => {
  await ensureReviewAnalyzed(page);
  await openDemoSection(page, "הכנה למבחן");
  await expect(page).toHaveURL(/\/courses\/\d+\/exams$/);

  const radar = page.getByRole("region", { name: "רמזים למבחן" });
  await expect(radar).toBeVisible();
  const topics = radar.getByRole("list", { name: "משקל הנושאים" });
  const hits = radar.getByRole("list", { name: "רמזים מההרצאות" }).getByRole("listitem");
  await expect(hits).toHaveCount(HITS);
  await expect(radar.getByText("את הניסוח הזה לא בדיוק ראיתם")).toBeVisible();
  await expectNoPhoneOverflow(page);

  const filter = radar.getByRole("group", { name: "סינון הרמזים" });
  const graphs = topics.getByRole("button", { name: /^שאלות גרפים ואלגוריתמים חמדניים/ });
  await graphs.click();
  await expect(graphs).toHaveAttribute("aria-pressed", "true");
  await expect(hits).toHaveCount(1);
  await topics.getByRole("button", { name: /^קריאה והבנה של שאלות/ }).click();
  await expect(hits).toHaveCount(2);
  await expect(filter.getByRole("status")).toHaveText("מוצגים שני רמזים מתוך 3");
  await filter.getByRole("button", { name: "הכל 3 רמזים" }).click();
  await expect(graphs).toHaveAttribute("aria-pressed", "false");
  await expect(hits).toHaveCount(HITS);

  const first = hits.first();
  await expect(first.getByText(REVIEW_LECTURE)).toBeVisible();
  await first.getByRole("link", { name: /^לקטע בתמלול של / }).click();
  await expect(page).toHaveURL(/\/courses\/\d+\/lectures\/\d+\?seg=6$/);
  await expect(page.locator("[data-highlighted]")).toBeVisible();
});

test("a lecture practice card shows its origin and links back after checking", async ({ page }) => {
  await openReviewCards(page);

  await expect(page.getByText("מההרצאה")).toBeVisible();
  const card = page.getByTestId("flashcard-question");
  await expect(card.getByRole("link", { name: /לקטע בתמלול ב-/ })).toHaveCount(0);

  await card.getByRole("group", { name: "אפשרויות תשובה" }).getByRole("button").first().click();
  await page.getByRole("button", { name: "בדיקה" }).click();
  const rewatch = card.getByRole("link", { name: /לקטע בתמלול ב-/ });
  await expect(rewatch).toBeVisible();
  await expect(rewatch).toHaveText(/^▶ (\d+:)?\d{2}:\d{2}$/);
  await expectNoPhoneOverflow(page);

  // The lecture opens in a new tab, so the round stays open here.
  const opened = page.waitForEvent("popup");
  await rewatch.click();
  const lecture = await opened;
  await expect(lecture).toHaveURL(/\/courses\/\d+\/lectures\/\d+\?seg=\d+$/);
  await expect(lecture.locator("[data-highlighted]")).toBeVisible();
  await expect(card).toBeVisible();
});
