/**
 * The course-wide exam radar and lecture-grounded practice on the seeded Algorithms 1 course,
 * whose Lecture 1 analysis ships with the seed: radar topics filter the flagged moments, a
 * timestamp opens the lecture at that moment, and a generated practice card says it came from
 * the lecture and links back to it once checked.
 */
import { expect, type Page, test } from "@playwright/test";

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

/**
 * Switch to the seeded Algorithms 1 course and open one of its sections.
 *
 * @param page Playwright page.
 * @param section The section's side column link name.
 */
async function openAlgorithmsSection(page: Page, section: string) {
  await page.goto("/");
  const side = page.getByRole("navigation", { name: "הקורס" });
  await page.getByRole("button", { name: "החלפת קורס" }).click();
  await page.getByRole("menuitem", { name: /אלגוריתמים 1 \(דמו\)/ }).click();
  await side.getByRole("link", { name: section }).click();
}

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
  await page.setViewportSize(DESKTOP);
  await openAlgorithmsSection(page, "הכנה למבחן");
  await expect(page).toHaveURL(/\/courses\/\d+\/exams$/);

  const radar = page.getByRole("region", { name: "זה יהיה במבחן" });
  await expect(radar).toBeVisible();
  const topics = radar.getByRole("list", { name: "משקל הנושאים" });
  const hits = radar.getByRole("list", { name: "רגעים מההרצאות" }).getByRole("listitem");
  await expect(hits).toHaveCount(7);
  await expect(radar.getByText("ובמבחן זו נקודה שבודקים")).toBeVisible();
  await expectNoPhoneOverflow(page);

  await topics.getByRole("button", { name: /^דוגמה נגדית לאלגוריתם חמדני/ }).click();
  await expect(hits).toHaveCount(2);
  await topics.getByRole("button", { name: "הכל" }).click();
  await expect(hits).toHaveCount(7);

  const first = hits.first();
  await expect(first.getByText(/אלגוריתמים 1 שיעור 1/)).toBeVisible();
  await first.getByRole("link", { name: /^לקטע בתמלול של / }).click();
  await expect(page).toHaveURL(/\/courses\/\d+\/lectures\/\d+\?seg=8$/);
  await expect(page.locator("[data-highlighted]")).toBeVisible();
});

test("a lecture practice card shows its origin and links back after checking", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await openAlgorithmsSection(page, "תרגול");
  await page.getByRole("button", { name: "תרגול שאלות קיימות" }).click();
  await page.getByRole("combobox", { name: "הרצאה" }).click();
  await page.getByRole("option", { name: /אלגוריתמים 1 שיעור 1/ }).click();
  await page.getByRole("radiogroup", { name: "סוג תשובה" }).getByText("בחירה").click();
  await page.getByRole("button", { name: "התחלת תרגול" }).click();

  await expect(page.getByText("מההרצאה")).toBeVisible();
  const card = page.getByTestId("flashcard-question");
  await expect(card.getByRole("link", { name: /לקטע בתמלול ב-/ })).toHaveCount(0);

  await card.getByRole("group", { name: "אפשרויות תשובה" }).getByRole("button").first().click();
  await page.getByRole("button", { name: "בדיקה" }).click();
  const rewatch = card.getByRole("link", { name: /לקטע בתמלול ב-/ });
  await expect(rewatch).toBeVisible();
  await expect(rewatch).toHaveText(/^▶ \d{2}:\d{2}$/);
  await expectNoPhoneOverflow(page);

  // The lecture opens in a new tab, so the round stays open here.
  const opened = page.waitForEvent("popup");
  await rewatch.click();
  const lecture = await opened;
  await expect(lecture).toHaveURL(/\/courses\/\d+\/lectures\/\d+\?seg=\d+$/);
  await expect(lecture.locator("[data-highlighted]")).toBeVisible();
  await expect(card).toBeVisible();
});
