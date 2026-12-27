/**
 * The product's operational principle, end to end in a real browser:
 * create a course, drop a lecture transcript, find it again after a reload,
 * open it and search it; then manage a deadline; then practise.
 */
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";

const SAMPLE = path.resolve(import.meta.dirname, "../../samples/lecture-03.transcript.md");

/**
 * The course side column.
 *
 * @param page Playwright page.
 * @returns Its locator.
 */
const sideColumn = (page: Page) => page.getByRole("navigation", { name: "הקורס" });

/** The seeded course's name. */
const SEEDED = "Engineering of Advanced Software Solutions";

/**
 * Open the seeded course from its card in the Control Center on "/".
 *
 * @param page Playwright page.
 */
async function openSeededCourse(page: Page) {
  await page.goto("/");
  await page
    .getByRole("region", { name: "הקורסים שלי" })
    .getByRole("link", { name: new RegExp(SEEDED) })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: SEEDED })).toBeVisible();
}

/**
 * Create a course from the course switcher and wait for its desk to open.
 * The Control Center on "/" has the course switcher in its side column.
 *
 * @param page Playwright page.
 * @param name Unique course name for this test.
 */
async function createCourse(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "החלפת קורס" }).click();
  await page.getByRole("menuitem", { name: "קורס חדש" }).click();
  await page.getByLabel(/שם הקורס/).fill(name);
  await page.getByLabel(/קוד קורס/).fill("E2E");
  await page.getByLabel(/סמסטר/).fill("2027A");
  await page.getByRole("button", { name: "יצירה" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

test("a dropped transcript is saved, survives a reload, and can be searched", async ({ page }) => {
  await createCourse(page, `קורס בדיקה ${Date.now()}`);
  await sideColumn(page).getByRole("link", { name: "הרצאות", exact: true }).click();
  await expect(page.getByText(/עוד אין הרצאות/)).toBeVisible();

  await page.getByRole("button", { name: "הוספת הרצאה" }).first().click();
  const dialog = page.getByRole("dialog");
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "בחירת קבצים" }).click();
  await (await chooser).setFiles(SAMPLE);
  await expect(dialog.getByText(/יובא/)).toBeVisible();

  await page.reload();
  const lecture = page.getByRole("list", { name: "רשימת ההרצאות" }).getByRole("link", {
    name: /שיעור 3: התמדה/,
  });
  await expect(lecture).toBeVisible();

  await lecture.click();
  await page.getByRole("button", { name: /^פעולות להרצאה / }).click();
  await page.getByRole("menuitem", { name: "צפייה בתמלול המלא" }).click();
  await page.getByRole("textbox", { name: "חיפוש בתמלול" }).fill("הדגל");
  await expect(page.getByText("נמצא קטע אחד")).toBeVisible();
  await expect(page.locator("mark")).toHaveText(["הדגל"]);
});

test("a task can be added, completed and deleted", async ({ page }) => {
  await createCourse(page, `קורס משימות ${Date.now()}`);
  await sideColumn(page).getByRole("link", { name: "המשימות שלי" }).click();
  await page.getByRole("button", { name: "משימה חדשה" }).click();
  await page.getByLabel(/כותרת/).fill("הגשת תרגיל 2");
  await page.getByLabel(/מועד הגשה/).fill("2099-11-30T23:59");
  await page.getByRole("button", { name: "יצירה" }).click();
  await expect(page.getByText("הגשת תרגיל 2")).toBeVisible();

  await page.getByRole("combobox", { name: "סטטוס: הגשת תרגיל 2" }).click();
  await page.getByRole("option", { name: "בוצע" }).click();
  // A finished task moves into the closed group under the list.
  await page.getByRole("button", { name: "משימות שבוצעו (1)" }).click();
  await expect(page.getByRole("combobox", { name: "סטטוס: הגשת תרגיל 2" })).toHaveValue("בוצע");

  await page.getByRole("button", { name: "פעולות: הגשת תרגיל 2" }).click();
  await page.getByRole("menuitem", { name: "מחיקה" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "מחיקה" }).click();
  // The toast about finishing the task names it too, and stays open for its undo.
  await expect(page.getByRole("main").getByText("הגשת תרגיל 2")).toHaveCount(0);
});

test("the seeded course can be practised and an answer is graded", async ({ page }) => {
  await openSeededCourse(page);
  await sideColumn(page).getByRole("link", { name: "תרגול" }).click();
  await page.getByRole("button", { name: "תרגול שאלות קיימות" }).click();
  await page.getByText("בחירה", { exact: true }).click();
  await page.getByRole("button", { name: "התחלת תרגול" }).click();
  await expect(page.getByText(/שאלה 1 מתוך/)).toBeVisible();

  await page.getByRole("group", { name: "אפשרויות תשובה" }).getByRole("button").first().click();
  await page.getByRole("button", { name: "בדיקה", exact: true }).click();
  await expect(page.getByText(/תשובה נכונה!|לא בדיוק|קיבלתם \d+ מתוך \d+ נקודות/)).toBeVisible();
  await expect(page.getByRole("button", { name: /השאלה הבאה|סיכום/ })).toBeVisible();
});

test("a lecture opens its practice cards right inside its exercise mode", async ({ page }) => {
  await openSeededCourse(page);
  await sideColumn(page).getByRole("link", { name: "הרצאות", exact: true }).click();
  await page.getByRole("link", { name: /EASS שיעור 1/ }).click();
  await page.getByRole("tab", { name: /תרגול/ }).click();
  await expect(page.getByText(/שאלה 1 מתוך/)).toBeVisible();
});
