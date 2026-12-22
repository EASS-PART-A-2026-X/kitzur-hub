/// <reference lib="dom" />
/**
 * What a grader without an API key sees first: separated facts on the course screen and the
 * notice that offline exams are a fixed example.
 */
import { expect, type Page, test } from "@playwright/test";

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
/** Everything on the course screen that sets short values side by side. */
const ROWS = ".kh-facts, .kh-table tbody tr, .kh-table td:nth-child(2)";
/** The separator dot has 6px on each side, so facts closer than this have it on a wrong side. */
const MIN_GAP_PX = 12;

/**
 * Measure the space between the texts of neighbours that share a line.
 *
 * @param page Playwright page.
 * @returns One gap in px per pair.
 */
const textGaps = (page: Page) =>
  page.locator(ROWS).evaluateAll((rows) =>
    rows.flatMap((row) => {
      const boxes = Array.from(row.children, (item) => {
        const text = document.createRange();
        text.selectNodeContents(item);
        return text.getBoundingClientRect();
      });
      return boxes
        .slice(1)
        .map((box, index) => ({ box, previous: boxes[index] }))
        .filter(({ box, previous }) => box.top < previous.bottom && previous.top < box.bottom)
        .map(({ box, previous }) => previous.left - box.right);
    }),
  );

test("values on the course screen never run together", async ({ page }) => {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto("/courses/1");
    await expect(page.locator(".kh-table .kh-facts").first()).toBeVisible();
    const gaps = await textGaps(page);
    expect(gaps.length).toBeGreaterThan(0);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(MIN_GAP_PX);
  }
});

test("the exams page says that offline results are a fixed example", async ({ page }) => {
  await page.goto("/courses/1/exams");
  await expect(page.getByText(/דוגמה קבועה, שאינה מבוססת על הקובץ שהעליתם/)).toBeVisible();
});
