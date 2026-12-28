/**
 * Visible states of a practice round: the checked answer's explanation above the phone's bottom
 * bar, a round stopped early or left open, and the setup of a lecture without questions.
 */
import { expect, type Page, test } from "@playwright/test";

const PHONE = { width: 390, height: 844 };
const EXPLANATION = "ההסבר נגלל מעל הסרגל התחתון.";
const QUESTIONS = ["שאלה ראשונה בסבב", "שאלה שנייה בסבב", "שאלה שלישית בסבב"];
const CHECK = { name: "בדיקה", exact: true };

/** Create an empty course. @param page Playwright page. @returns Its id. */
async function createCourse(page: Page): Promise<number> {
  const course = await page.request.post("/api/courses", {
    data: { name: `קורס סבב ${Date.now()}`, code: "E2E", semester: "2027A" },
  });
  return (await course.json()).id;
}

/** Start a round of three choice questions in a new course. @param page Playwright page. */
async function startRound(page: Page) {
  const id = await createCourse(page);
  for (const prompt of QUESTIONS) {
    await page.request.post(`/api/courses/${id}/questions`, {
      data: {
        prompt,
        parts: [
          {
            id: "a",
            label: "א",
            points: 1,
            answer_type: "choice",
            options: ["טעות", "עוד טעות", "גם טעות", "נכון"],
            correct_index: 3,
            explanation: EXPLANATION,
          },
        ],
      },
    });
  }
  await page.goto(`/courses/${id}/practice`);
  await page.getByRole("button", { name: "תרגול שאלות קיימות" }).click();
  await page.getByRole("button", { name: "התחלת תרגול" }).click();
}

/** Check the first, wrong option. @param page Playwright page. */
async function answerWrong(page: Page) {
  await page.getByRole("button", { name: "טעות", exact: true }).click();
  await page.getByRole("button", CHECK).click();
  await expect(page.getByText(EXPLANATION)).toBeVisible();
}

test("on a phone the explanation of a checked answer ends above the bottom bar", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await startRound(page);
  await answerWrong(page);
  const bar = page.getByTestId("practice-action-bar");
  await expect
    .poll(async () => {
      const box = await bar.boundingBox();
      return box && Math.round(box.y + box.height);
    })
    .toBe(PHONE.height);
  await expect
    .poll(async () => {
      const text = await page.getByText(EXPLANATION).boundingBox();
      const box = await bar.boundingBox();
      return text && box && text.y + text.height <= box.y;
    })
    .toBe(true);
});

test("a round survives a reload, and stopping it shows the answered questions", async ({
  page,
}) => {
  await startRound(page);
  await answerWrong(page);
  await page.getByRole("button", { name: "השאלה הבאה" }).click();
  await page.reload();
  await expect(page.getByText("הגעתם לשאלה 2 מתוך 3")).toBeVisible();
  await page.getByRole("button", { name: "המשך התרגול" }).click();
  await expect(page.getByText("שאלה 2 מתוך 3")).toBeVisible();
  await page.getByRole("button", { name: "סיום עכשיו" }).click();
  await expect(page.getByText("עניתם נכון על 0 מתוך 1.")).toBeVisible();
  await expect(page.getByText("עצרתם לפני הסוף: 1 מתוך 3 שאלות.")).toBeVisible();
  await expect(page.getByRole("button", { name: /תרגול מחדש/ })).toBeVisible();
});

test("the setup counts questions and offers to create them for an empty lecture", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await page.route(/\/api\/courses\/1\/practice\/counts/, (route) =>
    route.fulfill({
      json: [{ lecture_id: 1, questions: 4, answer_types: { choice: 4, final: 0, rubric: 0 } }],
    }),
  );
  await page.goto("/courses/1/practice");
  await page.getByRole("button", { name: "תרגול שאלות קיימות" }).click();
  await expect(page.getByRole("radio", { name: /תשובה קצרה/ })).toBeDisabled();
  await page.getByRole("combobox", { name: "על איזו הרצאה לתרגל?" }).click();
  await page.getByRole("option", { name: /EASS שיעור 2.*אין שאלות/ }).click();
  await expect(page.getByRole("button", { name: "יצירת 10 שאלות מההרצאה" })).toBeVisible();
  await expect(page.getByRole("button", { name: "התחלת תרגול" })).toHaveCount(0);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("the practice hub lists per-lecture counts and starts a lecture round in one click", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await page.goto("/courses/1/practice");
  await expect(page.getByRole("button", { name: "תרגול שאלות קיימות" })).toBeVisible();
  await expect(page.getByRole("button", { name: "יצירת תרגול חדש" })).toBeVisible();
  const bank = page.getByRole("region", { name: "מאגר השאלות לפי הרצאה" });
  await expect(bank).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await bank.getByRole("button", { name: "תרגול הרצאה" }).first().click();
  await expect(page.getByText(/שאלה 1 מתוך/)).toBeVisible();
});

test("the practice breadcrumb names the setup and leads back to the hub", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/courses/1/practice");
  await page.getByRole("button", { name: "תרגול שאלות קיימות" }).click();
  const trail = page.getByRole("navigation", { name: "נתיב ניווט" });
  await expect(trail.getByText("בחירת שאלות לתרגול")).toHaveAttribute("aria-current", "page");
  // Opened from further down the hub, the setup still starts at its top.
  await expect(trail).toBeInViewport({ ratio: 1 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await trail.getByRole("button", { name: "תרגול" }).click();
  await expect(page.getByRole("button", { name: "תרגול שאלות קיימות" })).toBeVisible();
  await expect(trail.getByText("תרגול")).toHaveAttribute("aria-current", "page");
});
