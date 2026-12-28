/**
 * The background threads on Home: they pass behind the content. Their switch, timing and curves are
 * unit tested in `tests/passing-thread.test.tsx`.
 */
import { expect, test } from "@playwright/test";

/** The longest pause before a pass, plus slack for a slow machine. */
const PASS_WAIT_MS = 12_000;
/** Threads in one pass. */
const THREADS = 3;

test("the threads pass behind the content of Home", async ({ page }) => {
  // The suite runs with reduced motion, which keeps the threads off.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator(".kh-thread-line")).toHaveCount(THREADS, { timeout: PASS_WAIT_MS });
  const layer = page.locator(".kh-thread");
  await expect(layer).toHaveCSS("z-index", "-1");
  await expect(layer).toHaveCSS("pointer-events", "none");
});
