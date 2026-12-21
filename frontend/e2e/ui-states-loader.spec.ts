/// <reference lib="dom" />
/**
 * Visible states of the lecture analysis loader: running lanes keep moving, a finished lane
 * settles. Kept apart from `ui-states.spec.ts`, which is at the test file length limit.
 * The job list and its event stream are served by the test, so the lanes hold still mid-run.
 */
import { expect, type Page, test } from "@playwright/test";

const DESKTOP = { width: 1440, height: 900 };
const JOB_ID = 9_001;
const JOBS_LIST = /\/api\/jobs(\?.*)?$/;
const JOB_EVENTS = /\/api\/jobs\/\d+\/events/;
/** The radar is checking, two chunks are written, and the task search found nothing. */
const STEPS = [
  { type: "attempt_started", attempt: 1 },
  { type: "radar_scanned", segments: 90, candidates: 2, candidate_marks: [0.2, 0.7] },
  { type: "summary_plan_built", total_chunks: 2, segments: 90, chunk_starts: [0, 920] },
  { type: "chunk_started", index: 1, total: 2 },
  { type: "chunk_started", index: 2, total: 2 },
  { type: "tasks_extracted", candidates: 0, tasks: 0 },
];

/**
 * Open the unanalyzed Lecture 2 with a running analysis served by the test.
 *
 * @param page Playwright page.
 * @returns The loader's lanes.
 */
async function runningLoader(page: Page) {
  await page.setViewportSize(DESKTOP);
  await page.goto("/");
  await page.getByRole("button", { name: "החלפת קורס" }).click();
  await page.getByRole("menuitem", { name: /אלגוריתמים 1 \(דמו\)/ }).click();
  const side = page.getByRole("navigation", { name: "הקורס" });
  await side.getByRole("link", { name: "הרצאות", exact: true }).click();
  await page
    .getByRole("list", { name: "רשימת ההרצאות" })
    .getByRole("link", { name: /שיעור 2: גרפים/ })
    .click();
  await expect(page).toHaveURL(/\/courses\/\d+\/lectures\/\d+$/);
  const [, courseId, lectureId] = page.url().match(/courses\/(\d+)\/lectures\/(\d+)/) ?? [];
  const job = {
    id: JOB_ID,
    kind: "analyze_lecture",
    status: "running",
    course_id: Number(courseId),
    attempt: 1,
    input: { lecture_id: Number(lectureId) },
    result: null,
    error: null,
    created_at: new Date().toISOString(),
    finished_at: null,
  };
  await page.route(JOBS_LIST, (route) => route.fulfill({ json: [job] }));
  await page.route(JOB_EVENTS, (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: STEPS.map(
        (step) => `event: ${step.type}\ndata: ${JSON.stringify({ data: step })}\n\n`,
      ).join(""),
    }),
  );
  await page.reload();
  return page.getByRole("list", { name: "שלבי ניתוח ההרצאה" }).locator(".kh-lane");
}

/**
 * Read the animation running on an element or one of its pseudo elements.
 *
 * @param element The element.
 * @param pseudo The pseudo element, or null for the element itself.
 * @returns The CSS animation name.
 */
function animationOf(element: Element, pseudo: string | null): string {
  return getComputedStyle(element, pseudo).animationName;
}

test("running loader lanes keep moving and a lane that found nothing settles", async ({ page }) => {
  // The suite runs with reduced motion; this test checks the full motion, so it turns it back on.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const lanes = await runningLoader(page);
  await expect(lanes).toHaveCount(3);
  const [radar, summary, tasks] = [lanes.nth(0), lanes.nth(1), lanes.nth(2)];
  await expect(summary).toContainText("סיכום");
  await expect(radar).toHaveAttribute("data-state", "running");
  await expect(summary).toHaveAttribute("data-state", "running");
  await expect(tasks).toHaveAttribute("data-state", "settled");
  await expect(tasks).toContainText("לא נמצאו משימות");

  const trace = radar.locator(".kh-lane-trace-path");
  expect(await trace.evaluate(animationOf, null)).toBe("kh-ll-trace");
  await expect(tasks.locator(".kh-lane-trace")).toHaveCount(0);
  const vessels = await summary.locator(".kh-vessels").evaluate((row) => {
    const box = row.getBoundingClientRect();
    const first = row.firstElementChild?.getBoundingClientRect();
    const last = row.lastElementChild?.getBoundingClientRect();
    return { start: (first?.left ?? 0) - box.left, end: box.right - (last?.right ?? 0) };
  });
  expect(Math.abs(vessels.start - vessels.end)).toBeLessThanOrEqual(1);
  await expect(radar.locator(".kh-scope-arm")).toBeVisible();
  const roll = summary.locator('.kh-vessel[data-status="active"] .kh-liquid-roll').first();
  expect(await roll.evaluate(animationOf, null)).toBe("kh-wave-roll");

  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await trace.evaluate(animationOf, null)).toBe("kh-ll-pulse");
  expect(await radar.locator(".kh-lane-icon").evaluate(animationOf, null)).toBe("kh-ll-pulse");
});
