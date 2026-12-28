/**
 * One-time Playwright setup: ensure the seeded Algorithms 1 review lecture has its analysis and
 * practice cards before parallel workers start, avoiding concurrent job races and repeated checks.
 */
import { test as setup } from "@playwright/test";
import { ensureReviewAnalyzed } from "./demo";

setup("prepare seeded review lecture analysis and cards", async ({ page }) => {
  await ensureReviewAnalyzed(page);
});
