/**
 * Visible states of the app shell: the sidebar rail, the colour scheme and the tasks page width.
 * Kept apart from `ui-states.spec.ts`, which is at the test file length limit.
 */
import { expect, type Page, test } from "@playwright/test";

const DESKTOP = { width: 1440, height: 900 };
const WIDE_SCREEN = { width: 1920, height: 1080 };
const PHONE = { width: 390, height: 844 };
/** `--kh-rail-width` plus rounding slack. */
const RAIL_MAX_PX = 72;
/** `--kh-page-narrow`. */
const NARROW_PAGE_PX = 760;
/** Body backgrounds of the two schemes (`--kh-ground`). */
const LIGHT_GROUND = "rgb(244, 242, 237)";
const DARK_GROUND = "rgb(19, 20, 22)";

/**
 * The course side column.
 *
 * @param page Playwright page.
 * @returns Its locator.
 */
const sideColumn = (page: Page) => page.getByRole("navigation", { name: "הקורס" });

test("the sidebar collapses to an icon rail and stays collapsed after a reload", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/courses/1");
  const side = sideColumn(page);
  await side.getByRole("button", { name: "כיווץ התפריט" }).click();
  await expect(side).toHaveAttribute("data-collapsed", "true");
  await expect(side.locator("svg.kh-logo-mark")).toBeVisible();
  await expect(side.locator(".kh-logo-wordmark")).toBeHidden();
  await expect
    .poll(async () => (await side.boundingBox())?.width ?? Number.POSITIVE_INFINITY)
    .toBeLessThanOrEqual(RAIL_MAX_PX);

  await page.reload();
  await expect(side).toHaveAttribute("data-collapsed", "true");
  await expect(side.locator(".kh-logo-wordmark")).toBeHidden();
  await side.getByRole("link", { name: "המשימות שלי" }).hover();
  await expect(page.getByRole("tooltip", { name: "המשימות שלי" })).toBeVisible();

  await side.getByRole("button", { name: "הרחבת התפריט" }).click();
  await expect(side).not.toHaveAttribute("data-collapsed");
  await expect(side.locator(".kh-logo-wordmark")).toBeVisible();
  await expect(side.getByText("הקורסים שלי")).toBeVisible();
});

test("the app starts light, switches to dark, and remembers it", async ({ page }) => {
  await page.goto("/courses/1");
  const body = page.locator("body");
  await expect(body).toHaveCSS("background-color", LIGHT_GROUND);

  await sideColumn(page).getByRole("button", { name: "מצב כהה" }).click();
  await expect(body).toHaveCSS("background-color", DARK_GROUND);
  await page.reload();
  await expect(body).toHaveCSS("background-color", DARK_GROUND);
  await sideColumn(page).getByRole("button", { name: "מצב בהיר" }).click();
  await expect(body).toHaveCSS("background-color", LIGHT_GROUND);
});

test("the lectures page lists the course's lectures as cards", async ({ page }) => {
  await page.goto("/courses/1");
  await sideColumn(page).getByRole("link", { name: "הרצאות", exact: true }).click();
  const cards = page.getByRole("list", { name: "רשימת ההרצאות" }).getByRole("link");
  await expect(cards.first()).toBeVisible();
  await cards.first().click();
  await expect(page).toHaveURL(/\/courses\/1\/lectures\/\d+$/);
  await expect(sideColumn(page).getByRole("link", { name: "הרצאות", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("on a wide screen the tasks page stays narrow with Add task next to the filter", async ({
  page,
}) => {
  await page.setViewportSize(WIDE_SCREEN);
  await page.goto("/courses/1/tasks");
  const filter = await page.getByRole("radiogroup", { name: "סינון לפי סטטוס" }).boundingBox();
  const add = await page.getByRole("button", { name: "משימה חדשה" }).boundingBox();
  const list = await page.locator(".kh-page-narrow").boundingBox();
  if (!filter || !add || !list) throw new Error("layout boxes missing");
  expect(list.width).toBeLessThanOrEqual(NARROW_PAGE_PX);
  // RTL: the button follows the filter on its left, with only the group gap between them.
  expect(filter.x - (add.x + add.width)).toBeLessThan(add.width);
});

test("a task's delete sits in its row menu, not on the row", async ({ page }) => {
  await page.goto("/courses/1/tasks");
  const rows = page.getByRole("list", { name: "רשימת המשימות" });
  await expect(rows.getByRole("listitem").first()).toBeVisible();
  await expect(rows.getByRole("button", { name: /^מחיקה/ })).toHaveCount(0);
  await rows
    .getByRole("button", { name: /^פעולות: / })
    .first()
    .click();
  await expect(page.getByRole("menuitem", { name: "מחיקה" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

/** Tolerance in pixels when checking that the Ask composer is horizontally centered in main. */
const CENTER_TOLERANCE_PX = 16;

test("the ask page centers its composer without dead space on one side", async ({ page }) => {
  await page.setViewportSize(WIDE_SCREEN);
  await page.goto("/courses/1/ask");
  const main = await page.getByRole("main").boundingBox();
  const form = await page.locator("form.kh-ask-form").boundingBox();
  if (!main || !form) throw new Error("layout boxes missing");
  const mainCenter = main.x + main.width / 2;
  const formCenter = form.x + form.width / 2;
  expect(Math.abs(mainCenter - formCenter)).toBeLessThanOrEqual(CENTER_TOLERANCE_PX);
});

test("a lecture card's settings gear opens edit and delete without navigating away", async ({
  page,
}) => {
  await page.goto("/courses/1/lectures");
  const list = page.getByRole("list", { name: "רשימת ההרצאות" });
  const gear = list.getByRole("button", { name: /^פעולות להרצאה / }).first();
  await gear.click();
  await expect(page.getByRole("menuitem", { name: "עריכה" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "מחיקה" })).toBeVisible();
  await expect(page).toHaveURL(/\/courses\/1\/lectures$/);
  await page.keyboard.press("Escape");
});

/** Timeout for an offline practice generation job to complete. */
const GENERATE_TIMEOUT_MS = 30_000;

test("the practice builder reveals steps progressively and generates flashcards live", async ({
  page,
}) => {
  await page.goto("/courses/1/practice");
  await page.getByRole("button", { name: "יצירת תרגול חדש" }).click();
  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "יצירה!" }).click();
  await expect(page.getByText(/שאלה 1 מתוך/)).toBeVisible({ timeout: GENERATE_TIMEOUT_MS });
});

test("course edit and delete sit inside the settings gear menu next to the title", async ({
  page,
}) => {
  await page.goto("/courses/1");
  const main = page.getByRole("main");
  await expect(main.getByRole("button", { name: "עריכה" })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "מחיקה" })).toHaveCount(0);
  await main.getByRole("button", { name: /^פעולות לקורס / }).click();
  await expect(page.getByRole("menuitem", { name: "עריכה" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "מחיקה" })).toBeVisible();
  await page.keyboard.press("Escape");
});

test("tasks empty state has one add CTA and filtered-empty offers show all", async ({ page }) => {
  await page.goto("/courses/2/tasks");
  await expect(page.getByRole("button", { name: "משימה חדשה" })).toBeVisible();
  await expect(page.getByRole("button", { name: "הוספת משימה" })).toHaveCount(0);

  await page.goto("/courses/1/tasks");
  await page
    .getByRole("radiogroup", { name: "סינון לפי סטטוס" })
    .getByText("בתהליך", { exact: true })
    .click();
  await expect(page.getByText('אין משימות בסטטוס "בתהליך".')).toBeVisible();
  await page.getByRole("button", { name: "הצגת כל המשימות" }).click();
  await expect(page.getByRole("list", { name: "רשימת המשימות" })).toBeVisible();
});

test("dashboard next-step and calendar agenda cards use uniform hairline borders", async ({
  page,
}) => {
  const courseRes = await page.request.post("/api/courses", {
    data: { name: `קורס כרטיסים ${Date.now()}`, code: "CARD", semester: "2027A" },
  });
  const { id } = await courseRes.json();
  const todayLocal = `${new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jerusalem" })}T23:59:00`;
  await page.request.post(`/api/courses/${id}/tasks`, {
    data: { title: "משימת היום", due_at: todayLocal },
  });
  await page.setViewportSize(DESKTOP);
  // The next step sits on the Desk; the calendar agenda only on the Control Center.
  for (const [path, selector] of [
    [`/courses/${id}`, ".kh-next"],
    ["/", ".kh-cal-item"],
  ]) {
    await page.goto(path);
    const card = page.locator(selector).first();
    await expect(card).toBeVisible();
    const widths = await card.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        start: style.borderInlineStartWidth,
        end: style.borderInlineEndWidth,
        top: style.borderBlockStartWidth,
        bottom: style.borderBlockEndWidth,
      };
    });
    expect(widths).toEqual({ start: "1px", end: "1px", top: "1px", bottom: "1px" });
  }
});

test("phone home bar and not-found page render the KitzurHub brand mark", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  const bar = page.locator("header.kh-phone-bar");
  await expect(bar.getByRole("link", { name: "KitzurHub" })).toBeVisible();
  await expect(bar.locator("svg.kh-logo-mark")).toBeVisible();
  await expect(bar.locator(".kh-logo-wordmark")).toBeVisible();

  await page.goto("/missing-route-check");
  await expect(page.locator("main svg.kh-brand-mark")).toBeVisible();
});

/** Viewport tolerance for the fixed phone practice bar bottom check. */
const BAR_BOTTOM_TOLERANCE_PX = 2;

/** Wait past the 220ms route animation so a forwards-filled transform would show up if present. */
const ROUTE_ANIMATION_SETTLE_MS = 350;

test("home dashboard shows what-next, weekly missions, and rotates the course switcher", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByRole("region", { name: "מה עושים עכשיו?" })).toBeVisible();
  await expect(main.getByRole("region", { name: "המשימות של השבוע" })).toBeVisible();

  const switcher = page.locator("button.kh-switcher").first();
  await switcher.click();
  await expect(switcher).toHaveAttribute("aria-expanded", "true");
  const transform = await switcher
    .locator(".kh-switcher-chevron")
    .evaluate((el) => getComputedStyle(el).transform);
  expect(transform).not.toBe("none");
  await expect(page.getByRole("menuitem", { name: "קורס חדש" })).toBeVisible();
});

test("on a phone with motion enabled the practice action bar stays fixed to the viewport bottom", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize(PHONE);
  await page.goto("/courses/1/practice");
  await page.getByRole("button", { name: /תרגול שאלות קיימות/ }).click();
  await page.getByRole("button", { name: "התחלת תרגול" }).click();
  const bar = page.locator(".kh-practice-bar");
  await expect(bar).toBeVisible();
  // Let the route entrance animation finish; `backwards` releases its containing block.
  await page.waitForTimeout(ROUTE_ANIMATION_SETTLE_MS);
  const box = await bar.boundingBox();
  if (!box) throw new Error("practice bar box missing");
  expect(Math.abs(box.y + box.height - PHONE.height)).toBeLessThanOrEqual(BAR_BOTTOM_TOLERANCE_PX);
});
