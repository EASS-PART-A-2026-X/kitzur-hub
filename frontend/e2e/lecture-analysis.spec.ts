/// <reference lib="dom" />
/**
 * Lecture analysis against the real offline stack (backend + AI_MODEL=test + Vite) on the seeded
 * Algorithms 1 demo course: the pre-analyzed Lecture 1 opens on its summary and radar and jumps
 * into the transcript; a fresh copy of Lecture 2 in its own course is analyzed live.
 */
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
/** The offline analysis runs three AI stages; give it room on a slow machine. */
const ANALYSIS_TIMEOUT_MS = 60_000;
/** The seeded Algorithms 1 Lecture 2 transcript, which the demo course leaves unanalyzed. */
const LECTURE_2 = new URL(
  "../../backend/app/seed_data/algorithms1/alg-lecture-02.transcript.md",
  import.meta.url,
);

/**
 * Open one lecture of the seeded Algorithms 1 course from its lectures page.
 *
 * @param page Playwright page.
 * @param title Part of the lecture's title.
 */
async function openAlgorithmsLecture(page: Page, title: RegExp) {
  await page.setViewportSize(DESKTOP);
  await page.goto("/");
  const side = page.getByRole("navigation", { name: "הקורס" });
  await page.getByRole("button", { name: "החלפת קורס" }).click();
  await page.getByRole("menuitem", { name: /אלגוריתמים 1 \(דמו\)/ }).click();
  await side.getByRole("link", { name: "הרצאות", exact: true }).click();
  await page
    .getByRole("list", { name: "רשימת ההרצאות" })
    .getByRole("link", { name: title })
    .click();
  await expect(page).toHaveURL(/\/courses\/\d+\/lectures\/\d+$/);
}

/**
 * Import Lecture 2 into a new course and open it, so the test starts from an unanalyzed lecture
 * even on a stack where an earlier run (E2E_BASE_URL) already analyzed the seeded one.
 *
 * @param page Playwright page.
 */
async function openFreshLecture(page: Page) {
  const course = await page.request.post("/api/courses", {
    data: { name: `ניתוח חי ${Date.now()}`, code: "LIVE", semester: "2027A" },
  });
  const { id: courseId } = await course.json();
  const lecture = await page.request.post(`/api/courses/${courseId}/lectures/import`, {
    multipart: {
      file: {
        name: "alg-lecture-02.transcript.md",
        mimeType: "text/markdown",
        buffer: readFileSync(LECTURE_2),
      },
    },
  });
  expect(lecture.ok()).toBe(true);
  const { id: lectureId } = await lecture.json();
  await page.setViewportSize(DESKTOP);
  await page.goto(`/courses/${courseId}/lectures/${lectureId}`);
}

/**
 * Assert the page has no horizontal overflow at desktop and phone widths.
 *
 * @param page Playwright page.
 */
async function expectNoOverflow(page: Page) {
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize(DESKTOP);
}

test("an analyzed lecture opens on its summary and previews a quote before opening the transcript", async ({
  page,
}) => {
  await openAlgorithmsLecture(page, /שיעור 1: תכנות דינמי/);
  await expect(page.getByRole("tab", { name: /סיכום ההרצאה/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const summary = page.getByRole("region", { name: "סיכום ההרצאה" });
  await summary.getByRole("navigation", { name: "מפת נושאים" }).getByRole("button").nth(1).click();
  await expect(page.locator("#kh-sum-s2")).toBeInViewport();
  await expect(summary.getByRole("region", { name: "מונחים" })).toBeVisible();
  const radar = page.getByRole("region", { name: "זה יהיה במבחן" });
  await expect(radar.getByText("נאמר שיופיע במבחן").first()).toBeVisible();
  await expectNoOverflow(page);

  await radar
    .getByRole("button", { name: /מעבר לתמלול/ })
    .first()
    .click();
  const modal = page.getByRole("dialog");
  await expect(modal).toBeVisible();
  await modal.getByRole("button", { name: "מעבר למיקום בתמלול המלא" }).click();
  await expect(page).toHaveURL(/\?seg=\d+$/);
  const linked = page.locator("[data-highlighted]");
  await expect(linked).toHaveCount(1);
  await expect(linked).toBeInViewport();
});

test("an unanalyzed lecture defaults to summary CTA and is analyzed live", async ({ page }) => {
  await openFreshLecture(page);
  await expect(page.getByRole("tab", { name: /סיכום ההרצאה/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const cta = page.getByRole("region", { name: "ההרצאה עוד לא נותחה" });
  await expect(cta).toBeVisible();
  await expectNoOverflow(page);

  await cta.getByRole("button", { name: "סכמו את ההרצאה" }).click();
  await expect(page.getByRole("region", { name: "סיכום ההרצאה" })).toBeVisible({
    timeout: ANALYSIS_TIMEOUT_MS,
  });
  await expect(page.getByRole("region", { name: "זה יהיה במבחן" })).toBeVisible();
  await page.getByRole("button", { name: /^פעולות להרצאה / }).click();
  await expect(page.getByRole("menuitem", { name: "ניתוח מחדש" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expectNoOverflow(page);
});

/** Allowed difference between two drawn positions: sub-pixel rounding of percentage widths. */
const ROUNDING_PX = 1;

/**
 * Turn a clock text such as "12:34" or "1:02:05" into seconds.
 *
 * @param clock The text.
 * @returns The seconds.
 */
function secondsOf(clock: string): number {
  return clock.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

/**
 * Measure an element that must be on the page.
 *
 * @param locator The element.
 * @returns Its box.
 */
async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("element has no box");
  return box;
}

/**
 * Check that the last topic ends where the timeline track ends.
 *
 * @param track The timeline track.
 */
async function expectTopicsFillTrack(track: Locator) {
  const trackBox = await boxOf(track);
  const last = await boxOf(track.locator(".kh-lbar-topic").last());
  const gap = trackBox.x + trackBox.width - (last.x + last.width);
  expect(Math.abs(gap)).toBeLessThanOrEqual(ROUNDING_PX);
}

test("the lecture timeline draws a hint at its time and its last topic up to the end", async ({
  page,
}) => {
  await openAlgorithmsLecture(page, /שיעור 1: תכנות דינמי/);
  const bar = page.getByRole("region", { name: "ציר הזמן של ההרצאה" });
  const track = bar.locator(".kh-lbar-track");
  await expectTopicsFillTrack(track);

  const mark = track.locator(".kh-lbar-mark:not([data-grouped])").first();
  const time = (await mark.getAttribute("aria-label"))?.match(/\(([\d:]+)\)$/)?.[1];
  const end = await bar.locator(".kh-lbar-ends .kh-ts").last().textContent();
  if (!time || !end) throw new Error("timeline times missing");
  const trackBox = await boxOf(track);
  const markBox = await boxOf(mark);
  const expected = trackBox.x + (trackBox.width * secondsOf(time)) / secondsOf(end);
  expect(Math.abs(markBox.x + markBox.width / 2 - expected)).toBeLessThanOrEqual(ROUNDING_PX);
});

test("on a phone topics and hints have their own 44px strips, and a topic opens below the bar", async ({
  page,
}) => {
  await openAlgorithmsLecture(page, /שיעור 1: תכנות דינמי/);
  await page.setViewportSize(PHONE);
  const track = page.getByRole("region", { name: "ציר הזמן של ההרצאה" }).locator(".kh-lbar-track");
  const topics = track.locator(".kh-lbar-topic");
  const mark = track.locator(".kh-lbar-mark").first();
  await expect(mark).toHaveCSS("width", "44px");
  await expectTopicsFillTrack(track);
  const topicBox = await boxOf(topics.last());
  const markBox = await boxOf(mark);
  expect(topicBox.height).toBeGreaterThanOrEqual(44);
  expect(markBox.height).toBeGreaterThanOrEqual(44);
  expect(markBox.y).toBeGreaterThanOrEqual(topicBox.y + topicBox.height);

  await topics.nth(3).click();
  const card = page.locator("#kh-sum-s4");
  await expect(card).toBeInViewport();
  const phoneBar = await boxOf(page.locator(".kh-phone-bar"));
  expect((await boxOf(card)).y).toBeGreaterThanOrEqual(phoneBar.y + phoneBar.height);
});
