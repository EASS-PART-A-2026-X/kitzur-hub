/**
 * Visible states of the summary topic map, the stepped materials upload and the task calendar menu.
 * Kept apart from `ui-states.spec.ts`, which is at the test file length limit.
 */
import { expect, type Page, test } from "@playwright/test";

const WIDE_SCREEN = { width: 1920, height: 1080 };
const PHONE = { width: 390, height: 844 };
/** A seeded EASS task with a future deadline. */
const DATED_TASK = "EX3: Complete product";

/**
 * Open the Algorithms 1 demo lecture whose summary is seeded.
 *
 * @param page Playwright page.
 * @returns The summary region.
 */
async function openDemoSummary(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "החלפת קורס" }).click();
  await page.getByRole("menuitem", { name: /אלגוריתמים 1 \(דמו\)/ }).click();
  await page
    .getByRole("navigation", { name: "הקורס" })
    .getByRole("link", { name: "הרצאות", exact: true })
    .click();
  await page.getByRole("link", { name: /שיעור 1: תכנות דינמי/ }).click();
  return page.getByRole("region", { name: "סיכום ההרצאה" });
}

test("on a wide screen the summary's sticky topic map jumps to a topic", async ({ page }) => {
  await page.setViewportSize(WIDE_SCREEN);
  const summary = await openDemoSummary(page);
  const map = summary.getByRole("navigation", { name: "מפת נושאים" });
  await expect(map).toBeVisible();
  await expect(summary.locator("aside")).toHaveCSS("position", "sticky");
  const second = map.getByRole("button").nth(1);
  await second.click();
  await expect(second).toHaveAttribute("aria-current", "location");
  await expect(page.locator("#kh-sum-s2")).toBeInViewport();
});

test("on a phone the summary hides its topic map", async ({ page }) => {
  // The phone folds the course menu, so the lecture is opened wide and the screen then narrows.
  await page.setViewportSize(WIDE_SCREEN);
  const summary = await openDemoSummary(page);
  await page.setViewportSize(PHONE);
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

test("Escape on a filled task form asks before discarding, and keeps the text", async ({
  page,
}) => {
  await page.goto("/courses/1/tasks");
  await page.getByRole("button", { name: "משימה חדשה" }).click();
  const form = page.getByRole("dialog", { name: "משימה חדשה" });
  await form.getByLabel(/כותרת/).fill("טיוטה");
  await page.keyboard.press("Escape");
  const discard = page.getByRole("dialog", { name: "לסגור בלי לשמור?" });
  const keepEditing = discard.getByRole("button", { name: "המשך עריכה" });
  // A question that closes on the same key press fades out without ever taking the focus.
  await expect(keepEditing).toBeFocused();
  await keepEditing.click();
  await expect(discard).toHaveCount(0);
  await expect(form.getByLabel(/כותרת/)).toHaveValue("טיוטה");
});
