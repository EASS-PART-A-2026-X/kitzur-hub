/**
 * Visible states of failed and unsaved forms: leaving a page, number errors, toasts, phone fields.
 */
import { expect, type Page, test } from "@playwright/test";

const PHONE = { width: 390, height: 844 };
const SERVER_ERROR = 500;
/** Share of the button's width where the number arrows used to cover it. */
const COVERED_SHARE = 0.2;

/**
 * Open the new task dialog of the demo course.
 *
 * @param page Playwright page.
 * @returns The dialog.
 */
async function openNewTask(page: Page) {
  await page.goto("/courses/1/tasks");
  await page.getByRole("button", { name: "משימה חדשה" }).click();
  return page.getByRole("dialog", { name: "משימה חדשה" });
}

test("browser Back asks before it drops a typed course", async ({ page }) => {
  await page.goto("/courses/1");
  await page.getByRole("link", { name: "KitzurHub" }).first().click();
  await page.getByRole("button", { name: "קורס חדש" }).first().click();
  const name = page.getByLabel(/שם הקורס/);
  await name.fill("רשתות");
  await page.evaluate(() => history.back());
  await expect(page.getByRole("dialog", { name: "לסגור בלי לשמור?" })).toBeVisible();
  await page.getByRole("button", { name: "המשך עריכה" }).click();
  await expect(name).toHaveValue("רשתות");
});

test("on a phone nothing covers the create button", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const dialog = await openNewTask(page);
  await expect(dialog.locator(".mantine-NumberInput-controls")).toBeHidden();
  const button = dialog.getByRole("button", { name: "יצירה" });
  const box = await button.boundingBox();
  if (!box) throw new Error("the create button has no box");
  await button.click({ position: { x: box.width * COVERED_SHARE, y: box.height / 2 } });
  await expect(dialog.getByLabel(/כותרת/)).toHaveAttribute("aria-invalid", "true");
});

test("a weight out of range stays as typed and is explained", async ({ page }) => {
  const dialog = await openNewTask(page);
  await dialog.getByLabel(/כותרת/).fill("EX9");
  await dialog.getByLabel(/משקל/).fill("150");
  await dialog.getByRole("button", { name: "יצירה" }).click();
  await expect(dialog.getByText("הזינו מספר בין 0 ל-100.")).toBeVisible();
  await expect(dialog.getByLabel(/משקל/)).toHaveValue("150");
});

test("a failed save keeps the keyboard on the save button", async ({ page }) => {
  await page.route("**/api/courses/1/tasks", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: SERVER_ERROR, json: {} })
      : route.continue(),
  );
  const dialog = await openNewTask(page);
  await dialog.getByLabel(/כותרת/).fill("EX9");
  const save = dialog.getByRole("button", { name: "יצירה" });
  await save.press("Enter");
  await expect(page.getByText("משהו השתבש בשרת. נסו שוב בעוד רגע.")).toBeVisible();
  await expect(save).toBeFocused();
});

test("on a phone an error names its task and leaves the menu button free", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.route("**/api/tasks/*", (route) => route.fulfill({ status: SERVER_ERROR, json: {} }));
  await page.goto("/courses/1/tasks");
  await page.getByRole("checkbox", { name: "סימון כבוצע: EX3: Complete product" }).click();
  await expect(page.locator(".mantine-Notification-root")).toContainText("EX3: Complete product");
  await page.locator(".kh-phone-bar").getByRole("button").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("a missing lecture links back to the list", async ({ page }) => {
  await page.goto("/courses/1/lectures/999");
  await page.getByRole("link", { name: "לכל ההרצאות" }).click();
  await expect(page).toHaveURL(/\/courses\/1\/lectures$/);
});
