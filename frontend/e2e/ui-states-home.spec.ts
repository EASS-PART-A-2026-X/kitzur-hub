/**
 * Home and Desk states of a fresh seed: the next deadline is on screen without paging the
 * calendar, another month opens on its own items, and a lecture row is one large link.
 */
import { expect, test } from "@playwright/test";

/** A point inside a lecture row at its inline end, far from the title. */
const ROW_CORNER = { x: 8, y: 8 };
/** The app's one date style with the hour a deadline always shows. */
const DEADLINE = /\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}/;

test("home shows the next submission with its hour on the course card", async ({ page }) => {
  await page.goto("/");
  const courses = page.getByRole("main").getByRole("region", { name: "הקורסים שלי" });
  await expect(courses.getByText(/ההגשה הבאה/).first()).toContainText(DEADLINE);
});

test("the calendar agenda follows the month on screen", async ({ page }) => {
  await page.goto("/");
  const calendar = page.getByRole("region", { name: "לוח שנה ומשימות" });
  const agendaDay = calendar.getByRole("heading", { level: 3 });
  const today = await agendaDay.textContent();
  await calendar.getByRole("button", { name: "החודש הבא" }).click();
  await expect(agendaDay).not.toHaveText(today ?? "");
  await expect(calendar.locator('[aria-pressed="true"]')).toHaveCount(1);
});

test("a click anywhere on a Desk lecture row opens that lecture", async ({ page }) => {
  await page.goto("/courses/1");
  const row = page.getByRole("region", { name: "הרצאות" }).getByRole("row").nth(1);
  const href = await row.getByRole("link").getAttribute("href");
  await row.click({ position: ROW_CORNER });
  await expect(page).toHaveURL(new RegExp(`${href}$`));
});
