/// <reference lib="dom" />
/**
 * Lecture analysis against the real offline stack (backend + AI_MODEL=test + Vite) on the seeded
 * Algorithms 1 demo course: the pre-analyzed Lecture 1 opens on its summary and radar and jumps
 * into the transcript; the unanalyzed Lecture 2 opens on its transcript and is analyzed live.
 */
import { expect, type Page, test } from "@playwright/test";

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
/** The offline analysis runs three AI stages; give it room on a slow machine. */
const ANALYSIS_TIMEOUT_MS = 60_000;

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

test("an analyzed lecture opens on its summary and radar and jumps into the transcript", async ({
  page,
}) => {
  await openAlgorithmsLecture(page, /שיעור 1: תכנות דינמי/);
  await expect(page.getByRole("tab", { name: "סיכום ורדאר" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const summary = page.getByRole("region", { name: "סיכום ההרצאה" });
  const second = summary.getByRole("button", { name: /פתיחת הנושא/ }).nth(1);
  await expect(second).toHaveAttribute("aria-expanded", "false");
  await second.click();
  await expect(second).toHaveAttribute("aria-expanded", "true");
  await expect(summary.getByRole("region", { name: "מונחים" })).toBeVisible();
  const radar = page.getByRole("region", { name: "זה יהיה במבחן" });
  await expect(radar.getByText("נאמר שיופיע במבחן").first()).toBeVisible();
  await expectNoOverflow(page);

  await radar
    .getByRole("button", { name: /מעבר לתמלול/ })
    .first()
    .click();
  await expect(page.getByRole("tab", { name: "תמלול" })).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/\?seg=\d+$/);
  const linked = page.locator("[data-highlighted]");
  await expect(linked).toHaveCount(1);
  await expect(linked).toBeInViewport();
});

test("an unanalyzed lecture is analyzed live into a summary, radar and practice cards", async ({
  page,
}) => {
  await openAlgorithmsLecture(page, /שיעור 2: גרפים/);
  await expect(page.getByRole("tab", { name: "תמלול" })).toHaveAttribute("aria-selected", "true");
  const cta = page.getByRole("region", { name: "ההרצאה עוד לא נותחה" });
  await expect(cta).toBeVisible();
  await expectNoOverflow(page);

  await cta.getByRole("button", { name: "ניתוח ההרצאה" }).click();
  await expect(page.getByRole("tab", { name: "סיכום ורדאר" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("region", { name: "סיכום ההרצאה" })).toBeVisible({
    timeout: ANALYSIS_TIMEOUT_MS,
  });
  await expect(page.getByRole("region", { name: "זה יהיה במבחן" })).toBeVisible();
  await expect(page.getByText(/כרטיסיות תרגול להרצאה|כרטיסיית תרגול אחת/)).toBeVisible();
  await expect(page.getByRole("button", { name: "ניתוח מחדש" })).toBeEnabled();
  await expectNoOverflow(page);
});
