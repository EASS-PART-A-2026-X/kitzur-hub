/**
 * Visible states of the summary topic map, the stepped materials upload and the task calendar menu.
 * Kept apart from `ui-states.spec.ts`, which is at the test file length limit.
 */
import { expect, type Page, test, type ViewportSize } from "@playwright/test";
import { ensureReviewAnalyzed, openDemoLecture, REVIEW_LECTURE } from "./demo";

const WIDE_SCREEN = { width: 1920, height: 1080 };
const PHONE = { width: 390, height: 844 };
/** A seeded EASS task with a future deadline. */
const DATED_TASK = "EX3: Complete product";

/**
 * Open the analyzed review lecture of the Algorithms 1 demo at a given screen size.
 *
 * @param page Playwright page.
 * @param viewport The screen size to end up with; the lecture is opened at desktop width.
 * @returns The summary region.
 */
async function openDemoSummary(page: Page, viewport: ViewportSize) {
  await ensureReviewAnalyzed(page);
  await openDemoLecture(page, REVIEW_LECTURE);
  await page.setViewportSize(viewport);
  return page.getByRole("region", { name: "סיכום ההרצאה" });
}

test("on a wide screen the summary's sticky topic map jumps to a topic", async ({ page }) => {
  const summary = await openDemoSummary(page, WIDE_SCREEN);
  const map = summary.getByRole("navigation", { name: "מפת נושאים" });
  await expect(map).toBeVisible();
  await expect(summary.locator("aside")).toHaveCSS("position", "sticky");
  const second = map.getByRole("button").nth(1);
  await second.click();
  await expect(second).toHaveAttribute("aria-current", "location");
  await expect(page.locator("#kh-sum-s2")).toBeInViewport();
});

test("on a phone the summary hides its topic map", async ({ page }) => {
  const summary = await openDemoSummary(page, PHONE);
  await expect(summary.locator(".kh-sum-card").first()).toBeVisible();
  await expect(summary.getByRole("navigation", { name: "מפת נושאים" })).toBeHidden();
});

test("materials upload grows step by step and sends only on the Upload click", async ({ page }) => {
  await page.goto("/courses/1/materials");
  await expect(page.getByText("גררו לכאן סילבוס או מבחני עבר")).toBeVisible();
  await expect(page.getByText("מה העליתם?")).toBeHidden();
  let posted = false;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/materials")) posted = true;
  });
  // Unique content: the backend refuses a file it already holds, so a rerun on the same database
  // must not resend the same bytes.
  const stamp = Date.now();
  await page.locator('input[type="file"]').setInputFiles({
    name: `syllabus-${stamp}.txt`,
    mimeType: "text/plain",
    buffer: Buffer.from(`שבוע 1: מבוא\nשבוע 2: FastAPI\nגרסה ${stamp}`),
  });
  await expect(page.getByText("מה העליתם?")).toBeInViewport();
  await page.getByRole("button", { name: "מבחן עבר", exact: true }).click();
  await expect(page.getByText("מתי היה המבחן? (לא חובה)")).toBeVisible();
  await page.getByRole("button", { name: "סילבוס", exact: true }).click();
  await expect(page.getByText("מתי היה המבחן? (לא חובה)")).toBeHidden();
  expect(posted).toBe(false);
  await page.getByRole("button", { name: "העלאה", exact: true }).click();
  await expect(page.getByText(/חולצו \d+ תווים/)).toBeVisible();
  await expect(page.getByText("מה העליתם?")).toBeHidden();
});

test("a dated task offers Google Calendar and an .ics download", async ({ page }) => {
  await page.goto("/courses/1/tasks");
  await page.getByRole("button", { name: `הוספה ליומן: ${DATED_TASK}` }).click();
  const google = page.getByRole("menuitem", { name: "Google Calendar" });
  await expect(google).toHaveAttribute("href", /calendar\.google\.com.*action=TEMPLATE/);
  await expect(google).toHaveAttribute("target", "_blank");
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: /הורדת קובץ יומן/ }).click();
  expect((await download).suggestedFilename()).toMatch(/^task-\d+\.ics$/);
});
