/// <reference lib="dom" />
/**
 * The drawn order of text without Hebrew: the DOM text is the same in both directions, so only
 * a real browser shows whether "0, 1" is drawn as "1, 0".
 */
import { expect, test } from "@playwright/test";

/** A sequence part whose key reads as another answer when its order is reversed. */
const SEQUENCE_QUESTION = {
  prompt: "חשבו את פונקציית התחילית",
  parts: [
    {
      id: "a",
      label: "א",
      points: 1,
      answer_type: "final",
      final_format: "sequence",
      final_key: { format: "sequence", items: ["0", "-1", "2", "3"] },
    },
  ],
};

test("a sequence answer key reads left to right in the order it is typed", async ({ page }) => {
  const course = await page.request.post("/api/courses", {
    data: { name: `קורס סדרות ${Date.now()}`, code: "E2E", semester: "2027A" },
  });
  const { id } = await course.json();
  await page.request.post(`/api/courses/${id}/questions`, { data: SEQUENCE_QUESTION });
  await page.goto(`/courses/${id}/practice`);
  await page.getByRole("button", { name: "תרגול שאלות קיימות" }).click();
  await page.getByRole("button", { name: "התחלת תרגול" }).click();
  await page.getByRole("textbox", { name: "התשובה שלכם" }).fill("0→-1→3→2");
  await page.getByRole("button", { name: "בדיקה", exact: true }).click();
  const key = page.getByText("0, -1, 2, 3", { exact: true });
  await expect(key).toBeVisible();
  const drawn = await key.evaluate((el) => {
    const text = el.firstChild;
    if (!(text instanceof Text)) return "";
    return [...text.data]
      .map((char, index) => {
        const range = document.createRange();
        range.setStart(text, index);
        range.setEnd(text, index + 1);
        return { char, left: range.getBoundingClientRect().left };
      })
      .sort((a, b) => a.left - b.left)
      .map(({ char }) => char)
      .join("");
  });
  expect(drawn).toBe("0, -1, 2, 3");
});
