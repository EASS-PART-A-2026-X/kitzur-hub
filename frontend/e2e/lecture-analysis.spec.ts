/// <reference lib="dom" />
/**
 * Lecture analysis against the real offline stack (backend + AI_MODEL=test + Vite): the
 * analyzed review lecture of the Algorithms 1 demo course opens on its summary and radar and jumps
 * into the transcript; an uploaded lecture in its own course is analyzed live.
 */
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { ANALYSIS_TIMEOUT_MS, ensureReviewAnalyzed, openDemoLecture, REVIEW_LECTURE } from "./demo";

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
/** A short synthetic lecture outside the seed, so its analysis is generated and not a ready one. */
const UPLOADED_LECTURE = new URL(
  "../../evals/datasets/algorithms-1/alg-lecture-02.transcript.md",
  import.meta.url,
);

/**
 * Import a lecture into a new course and open it, so the test starts from an unanalyzed lecture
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
        buffer: readFileSync(UPLOADED_LECTURE),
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
  await ensureReviewAnalyzed(page);
  await openDemoLecture(page, REVIEW_LECTURE);
  await expect(page.getByRole("tab", { name: /סיכום ההרצאה/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const summary = page.getByRole("region", { name: "סיכום ההרצאה" });
  await summary.getByRole("navigation", { name: "מפת נושאים" }).getByRole("button").nth(1).click();
  await expect(page.locator("#kh-sum-s2")).toBeInViewport();
  await expect(summary.getByRole("region", { name: "מונחים" })).toBeVisible();
  const radar = page.getByRole("region", { name: "זה יהיה במבחן" });
  await expect(radar.getByText("הודגש במיוחד").first()).toBeVisible();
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
