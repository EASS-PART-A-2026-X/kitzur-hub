/**
 * Visible states of the Tasks and Materials pages: task sections, undo toasts and held files.
 */
import { expect, type Page, test } from "@playwright/test";

/** Names may start a pixel apart from their details because of glyph side bearings. */
const EDGE_TOLERANCE_PX = 2;

/**
 * Create an empty course through the API.
 *
 * @param page Playwright page.
 * @returns The new course's id.
 */
async function newCourse(page: Page): Promise<number> {
  const course = await page.request.post("/api/courses", {
    data: { name: `קורס רשימות ${Date.now()}`, code: "E2E", semester: "2027A" },
  });
  const { id } = await course.json();
  return id;
}

test("finishing a task moves it to its section, moves focus on and can be undone", async ({
  page,
}) => {
  const id = await newCourse(page);
  for (const [title, status] of [
    ["ראשונה", "doing"],
    ["שנייה", "doing"],
  ]) {
    await page.request.post(`/api/courses/${id}/tasks`, { data: { title, status } });
  }
  await page.goto(`/courses/${id}/tasks`);
  await page.getByRole("button", { name: "סיימתי: ראשונה" }).press("Enter");
  await expect(page.getByRole("list", { name: "בוצע" }).getByText("ראשונה")).toBeVisible();
  await expect(page.getByRole("button", { name: "סיימתי: שנייה" })).toBeFocused();
  await page.getByRole("button", { name: "ביטול הפעולה" }).click();
  await expect(page.getByRole("list", { name: "בתהליך" }).getByText("ראשונה")).toBeVisible();
  await expect(page.getByRole("button", { name: "סיימתי: ראשונה" })).toBeFocused();
});

test("waiting files have their own kind, and stored names line up with their details", async ({
  page,
}) => {
  const id = await newCourse(page);
  await page.goto(`/courses/${id}/materials`);
  await page.locator('input[type="file"]').setInputFiles(
    ["Course syllabus.txt", "מבחן.txt"].map((name) => ({
      name,
      mimeType: "text/plain",
      buffer: Buffer.from(`תוכן הקובץ ${name}`),
    })),
  );
  await expect(page.getByText(/הקבצים עוד לא הועלו/)).toBeVisible();
  await expect(page.getByRole("button", { name: "ניקוי הרשימה" })).toHaveCSS(
    "border-top-width",
    "0px",
  );
  await page.getByRole("button", { name: "מבחן עבר", exact: true }).click();
  await page.getByRole("combobox", { name: /להעלאה: .*Course syllabus/ }).click();
  await page.getByRole("option", { name: "סילבוס" }).click();
  await page.getByRole("button", { name: "העלאה", exact: true }).click();

  const rows = page.getByRole("list", { name: "חומרי הקורס שהועלו" }).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  const english = rows.filter({ hasText: "Course syllabus.txt" });
  await expect(english.getByRole("combobox")).toHaveValue("סילבוס");
  const name = await english.getByText("Course syllabus.txt").boundingBox();
  const meta = await english.locator(".kh-row-meta").boundingBox();
  if (!name || !meta) throw new Error("layout boxes missing");
  const drift = Math.abs(name.x + name.width - (meta.x + meta.width));
  expect(drift).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
});

test("English and Hebrew task titles start at the same edge", async ({ page }) => {
  const id = await newCourse(page);
  for (const [title, status] of [
    ["EX1: Backend", "todo"],
    ["תרגיל שני", "todo"],
    ["EX2: Frontend", "done"],
    ["תרגיל שלישי", "done"],
  ]) {
    await page.request.post(`/api/courses/${id}/tasks`, { data: { title, status } });
  }
  await page.goto(`/courses/${id}/tasks`);
  for (const section of ["לביצוע", "בוצע"]) {
    const titles = page.getByRole("list", { name: section }).locator(".kh-task-title > span");
    await expect(titles).toHaveCount(2);
    const [first, second] = [await titles.nth(0).boundingBox(), await titles.nth(1).boundingBox()];
    if (!first || !second) throw new Error("layout boxes missing");
    const drift = Math.abs(first.x + first.width - (second.x + second.width));
    expect(drift).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  }
});
