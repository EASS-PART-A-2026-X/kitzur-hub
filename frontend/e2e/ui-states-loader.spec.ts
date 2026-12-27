/// <reference lib="dom" />
/**
 * Visible states of the lecture analysis loader: running lanes keep moving, a finished lane
 * settles. Kept apart from `ui-states.spec.ts`, which is at the test file length limit.
 * The job list and its event stream are served by the test, so the lanes hold still mid-run.
 */
import { expect, type Page, test } from "@playwright/test";
import { openDemoLecture, UNANALYZED_LECTURE } from "./demo";

const JOB_ID = 9_001;
const JOBS_LIST = /\/api\/jobs(\?.*)?$/;
const JOB_EVENTS = /\/api\/jobs\/\d+\/events/;
/** The radar confirmed one of its two moments. */
const RADAR_CLASSIFIED = {
  type: "radar_classified",
  candidates: 2,
  hits: 1,
  hit_marks: [0.7],
};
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
 * @param steps The job's events so far.
 * @returns The loader's lanes.
 */
async function runningLoader(page: Page, steps: { type: string }[] = STEPS) {
  await openDemoLecture(page, UNANALYZED_LECTURE);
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
      body: steps
        .map((step) => `event: ${step.type}\ndata: ${JSON.stringify({ data: step })}\n\n`)
        .join(""),
    }),
  );
  await page.reload();
  return page.getByRole("list", { name: "שלבי סיכום ההרצאה" }).locator(".kh-lane");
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

test("the radar sweeps around its exact centre in step with the strip, then settles on hits", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const radar = (await runningLoader(page)).nth(0);
  const sweep = radar.locator(".kh-scope-sweep");
  const scan = radar.locator(".kh-strip-scan");
  await expect(radar.locator(".kh-scope-candidate")).toHaveCount(2);
  expect(await sweep.evaluate(animationOf, null)).toBe("kh-ll-spin");
  expect(await scan.evaluate(animationOf, null)).toBe("kh-ll-scan");

  const drift = await radar.evaluate((lane) => {
    const middle = (selector: string) => {
      const box = lane.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const [turn] = lane.querySelector(".kh-scope-sweep")?.getAnimations() ?? [];
    const lap = Number(turn.effect?.getComputedTiming().duration);
    turn.pause();
    return [0, 0.1, 0.25, 0.4, 0.6, 0.85].map((part) => {
      turn.currentTime = lap * part;
      const [hub, beam] = [middle(".kh-scope-hub"), middle(".kh-scope-sweep")];
      return Math.hypot(hub.x - beam.x, hub.y - beam.y);
    });
  });
  expect(Math.max(...drift)).toBeLessThan(0.1);

  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await sweep.evaluate(animationOf, null)).toBe("none");
  await expect(scan).toBeHidden();
  await expect(radar.locator(".kh-scope-candidate").first()).toBeVisible();

  await page.unrouteAll();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const settled = (await runningLoader(page, [...STEPS, RADAR_CLASSIFIED])).nth(0);
  await expect(settled).toHaveAttribute("data-state", "settled");
  await expect(settled.locator(".kh-scope-blip")).toHaveCount(1);
  expect(await settled.locator(".kh-scope-ping").evaluate(animationOf, null)).toBe("kh-ll-ping");
  await expect(settled.locator(".kh-scope-sweep, .kh-strip-scan")).toHaveCount(0);
});
