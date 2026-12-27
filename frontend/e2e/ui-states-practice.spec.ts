/**
 * Visible states of a running practice generation: it stays on screen after a tab change and a
 * reload, belongs to its own lecture, and opens its questions without a reload. Kept apart from
 * `ui-states.spec.ts`, which is at the test file length limit. The job list and its event stream
 * are served by the test, so the generation holds still until the test ends it.
 */
import { expect, type Page, test } from "@playwright/test";

const JOB_ID = 9_002;
const PRACTICE_JOBS = /\/api\/jobs\?.*kind=generate_practice/;
const JOB_EVENTS = new RegExp(`/api/jobs/${JOB_ID}/events`);
const GENERATING = "יוצרים עבורך תרגול חדש";
const QUESTION = /שאלה 1 מתוך/;
/** The browser reopens the served stream every few seconds; this leaves room for two rounds. */
const FINISH_TIMEOUT_MS = 15_000;
const PHONE = { width: 390, height: 844 };

/**
 * Open a lecture of the seeded EASS course and its practice tab.
 *
 * @param page Playwright page.
 * @param name The lecture's link text.
 */
async function openLecturePractice(page: Page, name: RegExp) {
  await page.goto("/courses/1/lectures");
  await page.getByRole("link", { name }).click();
  await expect(page).toHaveURL(/\/lectures\/\d+$/);
  await page.getByRole("tab", { name: /תרגול/ }).click();
}

/**
 * Serve a running generation for one lecture.
 *
 * @param page Playwright page.
 * @param lectureId The lecture it writes questions for.
 * @returns A function that ends the generation.
 */
async function serveGeneration(page: Page, lectureId: number) {
  let done = false;
  await page.route(PRACTICE_JOBS, (route) =>
    route.fulfill({
      json: [
        {
          id: JOB_ID,
          kind: "generate_practice",
          status: done ? "done" : "running",
          course_id: 1,
          attempt: 1,
          input: { lecture_id: lectureId, count: 5 },
          result: null,
          error: null,
          created_at: new Date().toISOString(),
          finished_at: null,
        },
      ],
    }),
  );
  await page.route(JOB_EVENTS, (route) => {
    const event = done
      ? { type: "practice_generated", lecture_id: lectureId, cards_saved: 5 }
      : { type: "attempt_started", attempt: 1 };
    return route.fulfill({
      contentType: "text/event-stream",
      body: `event: ${event.type}\ndata: ${JSON.stringify({ data: event })}\n\n`,
    });
  });
  return () => {
    done = true;
  };
}

test("a running practice generation survives a tab change and a reload, on its lecture only", async ({
  page,
}) => {
  await openLecturePractice(page, /EASS שיעור 1/);
  await expect(page.getByText(QUESTION)).toBeVisible();
  const lectureId = Number(new URL(page.url()).pathname.split("/").at(-1));
  const finish = await serveGeneration(page, lectureId);

  await page.reload();
  await page.getByRole("tab", { name: /תרגול/ }).click();
  await expect(page.getByText(GENERATING)).toBeVisible();
  await page.getByRole("tab", { name: /סיכום/ }).click();
  await expect(page.getByText(GENERATING)).toHaveCount(0);
  await page.getByRole("tab", { name: /תרגול/ }).click();
  await expect(page.getByText(GENERATING)).toBeVisible();

  await openLecturePractice(page, /EASS שיעור 2/);
  await expect(page.getByRole("tab", { name: /תרגול/, selected: true })).toBeVisible();
  await expect(page.getByText(QUESTION)).toBeVisible();
  await expect(page.getByText(GENERATING)).toHaveCount(0);

  await openLecturePractice(page, /EASS שיעור 1/);
  await expect(page.getByText(GENERATING)).toBeVisible();
  finish();
  await expect(page.getByText(QUESTION)).toBeVisible({ timeout: FINISH_TIMEOUT_MS });
  await expect(page.getByText(GENERATING)).toHaveCount(0);
});

test("the practice page picks a running generation up again after a reload", async ({ page }) => {
  const finish = await serveGeneration(page, 1);
  await page.goto("/courses/1/practice");
  await expect(page.getByText(GENERATING)).toBeVisible();
  await page.reload();
  await expect(page.getByText(GENERATING)).toBeVisible();
  finish();
  await expect(page.getByText(QUESTION)).toBeVisible({ timeout: FINISH_TIMEOUT_MS });
});

test("on a phone the fixed practice bar leaves the lecture tab's last button free", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await openLecturePractice(page, /EASS שיעור 1/);
  await expect(page.getByText(QUESTION)).toBeVisible();
  const another = page.getByRole("button", { name: "יצירת תרגול נוסף" });
  // As far down as the page goes: whatever the bar covers here can never be reached.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect
    .poll(async () => {
      const button = await another.boundingBox();
      const bar = await page.locator(".kh-practice-bar").boundingBox();
      return button !== null && bar !== null && button.y + button.height <= bar.y;
    })
    .toBe(true);
});
