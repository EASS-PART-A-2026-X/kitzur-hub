/**
 * Adding a lecture from a YouTube link in a real browser. YouTube itself is never reached: a link
 * that needs a fetch is answered by Playwright, and a link the backend rejects on its own (not
 * YouTube) goes to the real backend.
 */
import { expect, type Page, test } from "@playwright/test";
import { SOURCE_FORMAT } from "../src/api/generated";

const LINK = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const IMPORT_LINK = "**/api/courses/*/lectures/import-link";

/**
 * Create a course through the API and open its desk.
 *
 * @param page Playwright page.
 * @returns The course id.
 */
async function openNewCourse(page: Page) {
  const name = `קורס YouTube ${Date.now()}`;
  const response = await page.request.post("/api/courses", {
    data: { name, code: "E2E", semester: "2027A" },
  });
  const { id } = await response.json();
  await page.goto(`/courses/${id}`);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return Number(id);
}

/**
 * Open the Lectures page, open "Add lecture" and paste a link.
 *
 * @param page Playwright page on a course.
 * @param link The link to paste.
 * @returns The dialog.
 */
async function pasteLink(page: Page, link = LINK) {
  await page
    .getByRole("navigation", { name: "הקורס" })
    .getByRole("link", { name: "הרצאות", exact: true })
    .click();
  await page.getByRole("button", { name: "הוספת הרצאה" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("או קישור לסרטון ב-YouTube").fill(link);
  await dialog.getByRole("button", { name: "הוספה" }).click();
  return dialog;
}

test("a pasted YouTube link becomes a lecture with a link to open it", async ({ page }) => {
  const courseId = await openNewCourse(page);
  await page.route(IMPORT_LINK, (route) =>
    route.fulfill({
      status: 201,
      json: {
        id: 9999,
        course_id: courseId,
        title: "שיעור 5: גרפים",
        held_on: null,
        source_format: SOURCE_FORMAT.YOUTUBE,
        duration_sec: 3600,
        segment_count: 120,
        created_at: "2026-12-17T10:00:00Z",
      },
    }),
  );
  const dialog = await pasteLink(page);
  await expect(dialog.getByText('יובא: "שיעור 5: גרפים" (120 קטעים)')).toBeVisible();
  await expect(dialog.getByRole("link", { name: "פתיחה" })).toHaveAttribute(
    "href",
    /\/lectures\/9999/,
  );
  await expect(dialog.getByLabel("או קישור לסרטון ב-YouTube")).toHaveValue("");
});

test("a link that is not a YouTube video says so, from the real backend", async ({ page }) => {
  await openNewCourse(page);
  const dialog = await pasteLink(page, "https://vimeo.com/123");
  await expect(
    dialog.getByText("זה לא קישור לסרטון YouTube. הדביקו קישור לסרטון אחד."),
  ).toBeVisible();
});
