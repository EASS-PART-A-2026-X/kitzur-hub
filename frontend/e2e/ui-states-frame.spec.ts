/**
 * Visible states of the app frame: short windows, a course that fails, the skip link, page titles,
 * and the Zoom import page inside a course and with an unreadable link.
 */
import { expect, test } from "@playwright/test";

const SHORT_LAPTOP = { width: 1366, height: 640 };
const DESKTOP = { width: 1440, height: 900 };
/** `--kh-page-title`. */
const PAGE_TITLE_SIZE = "28px";
const TITLED_PAGES = ["/", "/status", "/courses/1", "/courses/1/lectures", "/courses/1/practice"];
const COURSE_REQUESTS = /^https?:\/\/[^/]+\/api\/courses(\/\d+)?(\?.*)?$/;

test("the side column never covers its own links in a short window", async ({ page }) => {
  await page.setViewportSize(SHORT_LAPTOP);
  await page.goto("/courses/1");
  const nav = page.getByRole("navigation", { name: "הקורס" });
  const materials = await nav.getByRole("link", { name: "חומרי הקורס" }).boundingBox();
  const zoom = await nav.getByRole("link", { name: "ייבוא מ-Zoom" }).boundingBox();
  if (!materials || !zoom) throw new Error("side column links have no box");
  expect(materials.y + materials.height).toBeLessThanOrEqual(zoom.y);
});

test("a course that fails to load keeps the menu and offers ways out", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.route(COURSE_REQUESTS, (route) =>
    route.fulfill({ status: 500, contentType: "application/json", body: "{}" }),
  );
  await page.goto("/courses/1/tasks");
  const main = page.getByRole("main");
  await expect(main.getByRole("alert")).toBeVisible();
  await expect(main.getByRole("heading", { level: 1, name: "המשימות שלי" })).toBeVisible();
  await expect(main.getByRole("link", { name: "בדיקת מצב המערכת" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "הקורס" })
    .getByRole("link", { name: "חומרי הקורס" })
    .click();
  await expect(page).toHaveURL("/courses/1/materials");
});

test("the skip link shows on the first Tab and lands on the page title", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/courses/1/practice");
  const title = page.getByRole("heading", { level: 1, name: "תרגול" });
  await expect(title).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "דילוג לתוכן" })).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(title).toBeFocused();
});

test("every page title has the same size", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  for (const path of TITLED_PAGES) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("font-size", PAGE_TITLE_SIZE);
  }
});

test("Zoom import opened from a course stays in it and explains a click on the bookmark", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/courses/1/lectures");
  await page.getByRole("main").getByRole("link", { name: "ייבוא מ-Zoom" }).click();
  await expect(page.getByRole("navigation", { name: "הקורס" })).toBeVisible();
  await page.getByRole("link", { name: "שליחה ל-KitzurHub" }).click();
  await expect(page.getByText("גוררים לסרגל הסימניות, לא לוחצים כאן")).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "חזרה לקורס" }).last().click();
  await expect(page).toHaveURL("/courses/1");
});

test("an unreadable Zoom link offers a file upload and the setup steps", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/import/zoom#abc");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "העלאת קובץ תמלול" }).click();
  await expect(page.getByRole("button", { name: "בחירת קבצים" })).toBeVisible();
  await page.getByRole("button", { name: "צעדי ההתקנה" }).click();
  await expect(page.getByRole("link", { name: "שליחה ל-KitzurHub" })).toBeVisible();
});
