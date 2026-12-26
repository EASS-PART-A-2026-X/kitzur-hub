/// <reference lib="dom" />
/**
 * Visible states the design audit found broken: a course without lectures, a deep link to a
 * transcript block taller than a phone screen, and a formula inside a Hebrew question.
 */
import { expect, type Page, test } from "@playwright/test";

const PHONE = { width: 390, height: 844 };
/** A block of the seeded second lecture that is taller than the phone screen. */
const TALL_BLOCK = "/courses/1/lectures/2?seg=20";
const FORMULA = "|d(s, u) - d(s, v)| \u2264 1";
const FORMULA_QUESTION = {
  prompt: `לכל קשת (u, v) בגרף לא מכוון וקשיר מתקיים ${FORMULA}, כאשר s הוא צומת המקור`,
  parts: [
    {
      id: "a",
      label: "א",
      points: 1,
      answer_type: "choice",
      options: ["כן", "לא"],
      correct_index: 0,
    },
  ],
};

/**
 * Create an empty course.
 *
 * @param page Playwright page.
 * @returns Its id.
 */
async function createCourse(page: Page): Promise<number> {
  const course = await page.request.post("/api/courses", {
    data: { name: `קורס ביקורת ${Date.now()}`, code: "E2E", semester: "2027A" },
  });
  return (await course.json()).id;
}

test("a course without lectures starts by adding the first one", async ({ page }) => {
  await page.goto(`/courses/${await createCourse(page)}`);
  const next = page.getByRole("region", { name: "הצעד הבא" });
  await expect(next.getByText("מתחילים מהרצאה אחת")).toBeVisible();
  await next.getByRole("button", { name: "הוספת הרצאה" }).click();
  await expect(page.getByRole("dialog", { name: "הוספת הרצאה" })).toBeVisible();
});

test("a link to a block taller than the phone shows where the block starts", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto(TALL_BLOCK);
  const block = page.locator(".kh-linked");
  await expect(block).toBeVisible();
  // The time cell is stretched to the row's height, so "in viewport" would pass on its middle.
  const box = await block.boundingBox();
  expect(box?.height).toBeGreaterThan(PHONE.height);
  expect(box?.y).toBeGreaterThanOrEqual(0);
});

test("a formula in a Hebrew question is drawn left to right on one line", async ({ page }) => {
  const id = await createCourse(page);
  await page.request.post(`/api/courses/${id}/questions`, { data: FORMULA_QUESTION });
  await page.setViewportSize(PHONE);
  await page.goto(`/courses/${id}/practice`);
  await page.getByRole("button", { name: "תרגול שאלות קיימות" }).click();
  await page.getByRole("button", { name: "התחלת תרגול" }).click();
  const prompt = page.getByText(FORMULA_QUESTION.prompt);
  await expect(prompt).toBeVisible();
  const drawn = await prompt.evaluate((element, formula) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node instanceof Text; node = walker.nextNode()) {
      const from = node.data.indexOf(formula);
      if (from < 0) continue;
      const boxes = [...formula].map((_, index) => {
        const range = document.createRange();
        range.setStart(node, from + index);
        range.setEnd(node, from + index + 1);
        return range.getBoundingClientRect();
      });
      return {
        ordered: boxes.every((box, index) => index === 0 || box.left >= boxes[index - 1].left),
        lines: new Set(boxes.map((box) => Math.round(box.top))).size,
      };
    }
    return null;
  }, FORMULA);
  expect(drawn).toEqual({ ordered: true, lines: 1 });
});
