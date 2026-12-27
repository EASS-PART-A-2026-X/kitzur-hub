/**
 * Visible states of the lecture list and lecture page: long file names on a phone, naming an
 * import, the bar over the transcript and leaving a deleted lecture.
 */
import { expect, type Page, test } from "@playwright/test";

const PHONE = { width: 390, height: 844 };
const ZOOM_FILE = "GMT20261101-080000_Recording.transcript.vtt";
const LONG_TITLE = "very_long_name_".repeat(6);
const CUE_COUNT = 300;

/**
 * Build a WebVTT file long enough to scroll, one cue per ten seconds.
 *
 * @param marker Text that makes the file unique, since a course refuses the same file twice.
 * @returns The file's content.
 */
function captions(marker: string): Buffer {
  const cues = Array.from({ length: CUE_COUNT }, (_, index) => {
    const minutes = String(Math.floor(index / 6)).padStart(2, "0");
    const seconds = (index % 6) * 10;
    const speaker = index % 2 === 0 ? "אחת" : "שתיים";
    return `00:${minutes}:${String(seconds).padStart(2, "0")}.000 --> 00:${minutes}:${seconds + 9}.000\n<v ${speaker}>${marker} קטע ${index}`;
  });
  return Buffer.from(`WEBVTT\n\n${cues.join("\n\n")}\n`);
}

/**
 * Create a course and open its lecture list on a phone.
 *
 * @param page Playwright page.
 */
async function openNewCourse(page: Page) {
  await page.setViewportSize(PHONE);
  const response = await page.request.post("/api/courses", {
    data: { name: `הרצאות ${Date.now()}`, code: "LEC", semester: "2027A" },
  });
  const { id } = await response.json();
  await page.goto(`/courses/${id}/lectures`);
}

/**
 * Import caption files through the "add lecture" dialog.
 *
 * @param page Playwright page on the lecture list.
 * @param names The file names.
 * @returns The dialog.
 */
async function importFiles(page: Page, names: string[]) {
  await page.getByRole("button", { name: "הוספת הרצאה" }).first().click();
  const dialog = page.getByRole("dialog", { name: "הוספת הרצאה" });
  await dialog
    .locator('input[type="file"]')
    .setInputFiles(
      names.map((name) => ({ name, mimeType: "text/vtt", buffer: captions(name.slice(0, 5)) })),
    );
  await expect(dialog.getByText(/^יובא/)).toHaveCount(names.length);
  return dialog;
}

/**
 * Check that the page is no wider than the phone.
 *
 * @param page Playwright page.
 */
async function expectNoOverflow(page: Page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(PHONE.width);
}

test("an import is named by its date, can be renamed in place, and a long name fits a phone", async ({
  page,
}) => {
  await openNewCourse(page);
  const dialog = await importFiles(page, [ZOOM_FILE, `${LONG_TITLE}.vtt`]);
  const form = dialog.getByRole("form", { name: /1\.11\.2026/ });
  await expect(form.getByLabel("תאריך ההרצאה")).toHaveValue("2026-11-01");
  await form.getByLabel("כותרת").fill("גרפים");
  await form.getByRole("button", { name: "שמירת הפרטים" }).click();
  await expect(dialog.getByText(/יובא: "גרפים"/)).toBeVisible();
  await expectNoOverflow(page);
  await page.keyboard.press("Escape");
  const list = page.getByRole("list", { name: "רשימת ההרצאות" });
  await expect(list.getByRole("link", { name: "גרפים" })).toBeVisible();
  await expectNoOverflow(page);
  await list.getByRole("link", { name: LONG_TITLE }).click();
  await expect(page.getByRole("heading", { level: 1, name: LONG_TITLE })).toBeVisible();
  await expectNoOverflow(page);
});

test("the way back stays on screen in a transcript, and a deleted lecture leads to the list", async ({
  page,
}) => {
  await openNewCourse(page);
  const dialog = await importFiles(page, [ZOOM_FILE]);
  await dialog.getByRole("link", { name: "פתיחה" }).click();
  await expect(page.getByRole("tab", { name: "סיכום ההרצאה" })).toBeVisible();
  await page.goto(`${page.url()}?seg=60`);
  await expect(page.locator("[data-highlighted]")).toBeInViewport();
  const back = page.getByRole("button", { name: "חזרה לסיכום" });
  await expect(back).toBeInViewport({ ratio: 1 });
  await back.click();
  await expect(page.getByRole("tab", { name: "סיכום ההרצאה", selected: true })).toBeVisible();

  await page.getByRole("button", { name: /^פעולות להרצאה / }).click();
  await page.getByRole("menuitem", { name: "מחיקה" }).click();
  const question = page.getByRole("dialog", { name: "מחיקת הרצאה" });
  await expect(question.getByRole("list", { name: "מה יימחק עם ההרצאה" })).toBeVisible();
  await question.getByRole("button", { name: "מחיקה" }).click();
  await expect(page).toHaveURL(/\/courses\/\d+\/lectures$/);
  await expect(page.getByText("ההרצאה נמחקה.")).toBeVisible();
  await expect(page.getByText("הפריט לא נמצא")).toHaveCount(0);
});
