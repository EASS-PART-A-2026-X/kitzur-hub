/**
 * The background thread on Home and the Desk: it passes behind the content and can be turned off.
 */
import { expect, test } from "@playwright/test";

/** The longest pause before a pass, plus slack for a slow machine. */
const PASS_WAIT_MS = 12_000;

/** Threads in one pass. */
const THREADS = 3;

// The suite runs with reduced motion, which keeps the thread off.
test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: "no-preference" }));

for (const path of ["/", "/courses/1"]) {
  test(`the threads pass behind the content of ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator(".kh-thread-line")).toHaveCount(THREADS, { timeout: PASS_WAIT_MS });
    const layer = page.locator(".kh-thread");
    await expect(layer).toHaveCSS("z-index", "-1");
    await expect(layer).toHaveCSS("pointer-events", "none");
  });
}

test("the thread stays off after it is turned off and the page reloads", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "כיבוי החוט ברקע" }).click();
  await expect(page.locator(".kh-thread")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "הפעלת החוט ברקע" })).toBeVisible();
  await expect(page.locator(".kh-thread")).toHaveCount(0);
});
