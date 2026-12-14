/// <reference lib="dom" />
/**
 * Visible UI states that unit tests cannot see: real CSS in a real browser.
 * Each test pins one state a refactor once changed with every other test green.
 */
import { expect, type Page, test } from "@playwright/test";

const STATUS_LABEL = { doing: "בעבודה", done: "הושלם" };
const TASK_TITLE = "משימת צבע";

/**
 * Open a fresh course's task tab with one task in status "doing".
 *
 * @param page Playwright page.
 * @returns The task's status combobox.
 */
async function taskInProgress(page: Page) {
  await page.goto("/");
  const side = page.getByRole("navigation", { name: "הקורס" });
  await side.getByRole("button", { name: "החלפת קורס" }).click();
  await page.getByRole("menuitem", { name: "קורס חדש" }).click();
  await page.getByLabel(/שם הקורס/).fill(`קורס מצבים ${Date.now()}`);
  await page.getByLabel(/קוד קורס/).fill("E2E");
  await page.getByLabel(/סמסטר/).fill("2027A");
  await page.getByRole("button", { name: "יצירה" }).click();
  await side.getByRole("link", { name: "משימות" }).click();
  await page.getByRole("button", { name: "משימה חדשה" }).click();
  await page.getByLabel(/כותרת/).fill(TASK_TITLE);
  await page.getByRole("button", { name: "יצירה" }).click();
  const status = page.getByRole("combobox", { name: `סטטוס: ${TASK_TITLE}` });
  await status.click();
  await page.getByRole("option", { name: STATUS_LABEL.doing }).click();
  await expect(status).toHaveValue(STATUS_LABEL.doing);
  return status;
}

test("a task status keeps its colour while its change is saving", async ({ page }) => {
  const status = await taskInProgress(page);
  const enabledColour = await status.evaluate((el) => getComputedStyle(el).color);

  // Hold the next status update so the select stays in its disabled (saving) state.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/tasks/*", async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    await held;
    return route.continue();
  });

  await status.click();
  await page.getByRole("option", { name: STATUS_LABEL.done }).click();
  await expect(status).toBeDisabled();
  await expect(status).toHaveCSS("color", enabledColour);
  release();
  await expect(status).toBeEnabled();
});
