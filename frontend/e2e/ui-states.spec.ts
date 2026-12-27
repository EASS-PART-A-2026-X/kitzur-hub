/// <reference lib="dom" />
/**
 * Visible UI states that unit tests cannot see: real CSS in a real browser.
 * Each test pins one state a refactor once changed with every other test green.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  ensureReviewAnalyzed,
  openDemoLecture,
  openDemoSection,
  openReviewCards,
  REVIEW_LECTURE,
} from "./demo";
import { BAD_GATEWAY } from "./http";

const STATUS_LABEL = { todo: "לביצוע", doing: "בתהליך", done: "בוצע" };
const TASK_TITLE = "משימת צבע";

/**
 * Open a fresh course's task tab with one task in status "doing".
 *
 * @param page Playwright page.
 * @returns The task's status combobox.
 */
async function taskInProgress(page: Page) {
  await page.goto("/");
  const side = page.getByRole("navigation", { name: "הקורס" });
  await page.getByRole("button", { name: "החלפת קורס" }).click();
  await page.getByRole("menuitem", { name: "קורס חדש" }).click();
  await page.getByLabel(/שם הקורס/).fill(`קורס מצבים ${Date.now()}`);
  await page.getByLabel(/קוד קורס/).fill("E2E");
  await page.getByLabel(/סמסטר/).fill("2027A");
  await page.getByRole("button", { name: "יצירה" }).click();
  await side.getByRole("link", { name: "המשימות שלי" }).click();
  await page.getByRole("button", { name: "משימה חדשה" }).click();
  await page.getByLabel(/כותרת/).fill(TASK_TITLE);
  await page.getByRole("button", { name: "יצירה" }).click();
  const status = page.getByRole("combobox", { name: `סטטוס: ${TASK_TITLE}` });
  await status.click();
  await page.getByRole("option", { name: STATUS_LABEL.doing }).click();
  await expect(status).toHaveValue(STATUS_LABEL.doing);
  return status;
}

test("a task status keeps its colour while its change is saving", async ({ page }) => {
  const status = await taskInProgress(page);
  const enabledColour = await status.evaluate((el) => getComputedStyle(el).color);

  // Hold the next status update so the select stays in its disabled (saving) state.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/tasks/*", async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    await held;
    return route.continue();
  });

  await status.click();
  await page.getByRole("option", { name: STATUS_LABEL.done }).click();
  await expect(status).toBeDisabled();
  await expect(status).toHaveCSS("color", enabledColour);
  release();
  // Saved, the finished task waits in the closed group below the open ones.
  await expect(status).toBeHidden();
  await page.getByRole("button", { name: "משימות שבוצעו (1)" }).click();
  await expect(status).toBeEnabled();
});

/** A question with every stimulus kind and one part of each answer type, made through the API. */
const RICH_QUESTION = {
  prompt: "שאלת תצוגה",
  stimuli: [
    { kind: "text", id: "story", title: "תרחיש", body: "ארבע ערים." },
    { kind: "table", id: "t", title: "טבלה", headers: ["w", "v"], rows: [["1", "2"]] },
    {
      kind: "graph",
      id: "g",
      title: "גרף",
      directed: true,
      nodes: [
        { id: "A", label: "A" },
        { id: "B", label: "B" },
        { id: "C", label: "C" },
      ],
      edges: [
        { source: "A", target: "B", weight: "X" },
        { source: "B", target: "C", weight: "4" },
      ],
    },
    { kind: "string", id: "p", title: "מחרוזת", value: "abab" },
    { kind: "math", id: "m", title: "נוסחה", latex: String.raw`\frac{a}{b}` },
  ],
  parts: [
    {
      id: "a",
      label: "א",
      points: 2,
      answer_type: "choice",
      options: ["O(n)", "O(nW)"],
      correct_index: 1,
    },
    {
      id: "b",
      label: "ב",
      points: 4,
      answer_type: "final",
      final_format: "edge_list",
      final_key: { format: "edge_list", edges: [["A", "B"]], ordered: false },
    },
    {
      id: "c",
      label: "ג",
      points: 4,
      answer_type: "rubric",
      model_solution: "לפי תכונת החתך.",
      rubric: [{ id: "cut", text: "חתך מתאים", points: 4 }],
    },
  ],
};

test("a rich question draws its stimuli with real CSS and grades every answer type", async ({
  page,
}) => {
  const course = await page.request.post("/api/courses", {
    data: { name: `קורס גירויים ${Date.now()}`, code: "E2E", semester: "2027A" },
  });
  const { id } = await course.json();
  await page.request.post(`/api/courses/${id}/questions`, { data: RICH_QUESTION });
  await page.goto(`/courses/${id}/practice`);
  await page.getByRole("button", { name: "תרגול שאלות קיימות" }).click();
  await page.getByRole("button", { name: "התחלת תרגול" }).click();
  const graph = page.getByRole("img", { name: /גרף עם 3 קודקודים/ });
  await expect(graph).toBeVisible();
  expect((await graph.boundingBox())?.width).toBeGreaterThan(0);
  await expect(graph.locator("marker")).toHaveCount(1);
  await expect(graph.locator('[data-edge="A-B"]')).toContainText("X");
  // KaTeX's stylesheet is bundled: the MathML copy is hidden and the fraction is drawn.
  await expect(page.locator(".kh-math .katex-mathml")).toHaveCSS("position", "absolute");
  await expect(page.locator(".kh-math .mfrac")).toBeVisible();
  await expect(page.locator(".kh-string-cell")).toHaveCount(4);
  await expect(page.getByRole("table")).toBeVisible();

  await expect(page.getByText("לפי תכונת החתך.")).toHaveCount(0);
  await page.getByRole("button", { name: "O(nW)" }).click();
  const answer = page.getByRole("textbox", { name: "התשובה שלכם" });
  await answer.fill("(A,B) X-Y");
  await page.getByRole("button", { name: "בדיקה", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "סעיף ב" }).getByText(/לא הצלחנו לקרוא את הצלעות/),
  ).toBeVisible();

  await answer.fill("B - A");
  await page.getByRole("button", { name: "בדיקה", exact: true }).click();
  await expect(page.getByText("לפי תכונת החתך.")).toBeVisible();
  // The total waits for the rubric ticks: until then it would count that part as zero.
  await expect(page.getByText(/^קיבלתם/)).toHaveCount(0);
  await page.getByRole("checkbox", { name: /חתך מתאים/ }).check();
  await page.getByRole("button", { name: "שמירת הסימון" }).click();
  await expect(page.getByText("קיבלתם 10 מתוך 10 נקודות.")).toBeVisible();
});

test("a hand-built exam template saves, confirms and fits a phone screen", async ({ page }) => {
  const course = await page.request.post("/api/courses", {
    data: { name: `קורס תבנית ${Date.now()}`, code: "E2E", semester: "2027A" },
  });
  const { id } = await course.json();
  await page.goto(`/courses/${id}`);
  await page
    .getByRole("navigation", { name: "הקורס" })
    .getByRole("link", { name: "הכנה למבחן" })
    .click();
  await expect(page).toHaveURL(`/courses/${id}/exams`);

  await page.getByRole("button", { name: "בניית תבנית ידנית" }).click();
  await page.getByLabel("נושא").fill("תכנון דינמי");
  await page.getByLabel("מה הסעיף בודק").fill("חישוב טבלת תרמיל");
  await page.getByLabel("תקרת ניקוד").fill("10");
  await page.getByRole("button", { name: "שמירת השינויים" }).click();
  await expect(page.getByText("טיוטה, מחכה לאישור")).toBeVisible();

  await page.getByRole("button", { name: "אישור התבנית" }).click();
  await expect(page.getByText("מאושרת", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("התבנית מאושרת, אפשר ליצור מבחן לדוגמה.")).toBeVisible();

  // The editor wraps instead of scrolling sideways at phone width.
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a summary lists open topics and jumps to a marked block", async ({ page }) => {
  await ensureReviewAnalyzed(page);
  await openDemoLecture(page, REVIEW_LECTURE);
  const summary = page.getByRole("region", { name: "סיכום ההרצאה" });
  const map = summary.getByRole("navigation", { name: "מפת נושאים" });
  await expect(map.getByRole("button").last()).toHaveText("בדיקה עצמית");
  await summary
    .getByRole("button", { name: /מעבר לתמלול/ })
    .first()
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "מעבר למיקום בתמלול המלא" }).click();
  const linked = page.locator("[data-highlighted]");
  await expect(linked).toBeVisible();
  const accent = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--kh-accent").trim(),
  );
  const border = await linked.evaluate((el) => getComputedStyle(el).borderInlineStartColor);
  const probe = await page.evaluate((color) => {
    const el = document.createElement("div");
    el.style.color = color;
    document.body.append(el);
    const value = getComputedStyle(el).color;
    el.remove();
    return value;
  }, accent);
  expect(border).toBe(probe);
});

test("the course radar keeps the serif off a student's quote and timestamps LTR", async ({
  page,
}) => {
  await ensureReviewAnalyzed(page);
  await openDemoSection(page, "הכנה למבחן");
  const radar = page.getByRole("region", { name: "רמזים למבחן" });
  const asked = radar.getByRole("listitem").filter({ hasText: "נשאל בכיתה" }).first();
  await expect(asked.locator(".kh-quote-text")).not.toHaveCSS("font-family", /Frank Ruhl Libre/);
  const ts = radar.getByRole("link", { name: /^לקטע בתמלול של / }).first();
  await expect(ts).toHaveAttribute("dir", "ltr");
});

test("a lecture choice card renders in flashcard UI without exam points chrome", async ({
  page,
}) => {
  await openReviewCards(page);

  const card = page.getByTestId("flashcard-question");
  await expect(card).toBeVisible();
  await expect(card.locator(".kh-fc-badge").first()).toBeVisible();
  await expect(card.getByText(/נק׳/)).toHaveCount(0);
  const firstOption = card.locator(".kh-fc-option").first();
  await firstOption.click();
  await expect(firstOption).toHaveAttribute("data-state", "picked");
  await page.getByRole("button", { name: "בדיקה" }).click();
  await expect(card.locator(".kh-flashcard-feedback")).toBeVisible();
  await expect(card.getByText(/קיבלתם .* מתוך .* נקודות/)).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a typed question takes its direction from its own text", async ({ page }) => {
  await page.goto("/courses/1/ask");
  const question = page.getByLabel(/השאלה שלכם/);
  await question.fill("מה ההבדל בין BFS ל-DFS?");
  await expect(question).toHaveCSS("unicode-bidi", "plaintext");
});

/** A wide desktop screen and layout width caps (`--kh-page-max`, `--kh-page-narrow`). */
const WIDE_SCREEN = { width: 1920, height: 1080 };
const OLD_PAGE_MAX_PX = 1100;
const FORM_MAX_PX = 760;
const DESK_TOOL_COUNT = 6;
const CENTER_TOLERANCE_PX = 4;

test("on a wide screen the page fills the width next to the course column", async ({ page }) => {
  await page.setViewportSize(WIDE_SCREEN);
  await page.goto("/courses/1/ask");
  const side = await page.getByRole("navigation", { name: "הקורס" }).boundingBox();
  const main = await page.getByRole("main").boundingBox();
  const form = await page.locator("form.kh-ask-form").boundingBox();
  if (!side || !main || !form) throw new Error("layout boxes missing");

  expect(main.width).toBeGreaterThan(OLD_PAGE_MAX_PX);
  // RTL: the panel's right edge meets the column's left edge.
  expect(side.x - (main.x + main.width)).toBeLessThan(side.width);
  // The composer stays centered and capped to the narrow column width instead of stretching full width.
  expect(form.width).toBeLessThanOrEqual(FORM_MAX_PX);
});

test("course Desk shows next step and lectures, and a sub-page leads back", async ({ page }) => {
  await page.setViewportSize(WIDE_SCREEN);
  await page.goto("/courses/1");
  const main = page.getByRole("main");
  const breadcrumb = page.getByRole("navigation", { name: "נתיב ניווט" });
  await expect(breadcrumb).toHaveCount(0);
  await expect(main.locator(".kh-desk-syllabus")).toBeVisible();
  const tools = main.getByRole("region", { name: "כלים" });
  await expect(tools).toBeVisible();
  await expect(tools.getByRole("link")).toHaveCount(DESK_TOOL_COUNT);
  await expect(main.getByRole("link", { name: "משימות פתוחות", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "לוח שנה ומשימות" })).toHaveCount(0);
  await expect(main.getByRole("region", { name: "הצעד הבא" })).toBeVisible();
  const mainBox = await main.boundingBox();
  const desk = await main.locator(".kh-desk").boundingBox();
  if (!mainBox || !desk) throw new Error("desk box missing");
  expect(desk.width).toBeLessThanOrEqual(FORM_MAX_PX);
  const startGap = desk.x - mainBox.x;
  const endGap = mainBox.x + mainBox.width - (desk.x + desk.width);
  expect(Math.abs(startGap - endGap)).toBeLessThanOrEqual(CENTER_TOLERANCE_PX);
  const lectures = main.getByRole("region", { name: "הרצאות" });
  await expect(lectures.getByRole("row").nth(1)).toBeVisible();
  await lectures.getByRole("row").nth(1).click();
  await expect(page).toHaveURL(/\/courses\/1\/lectures\/\d+$/);
  await expect(breadcrumb.getByText("הרצאות")).toHaveAttribute("aria-current", "page");
  await breadcrumb.getByRole("link").click();
  await expect(page).toHaveURL(/\/courses\/1$/);
  const nav = page.getByRole("navigation", { name: "הקורס" });
  await nav.getByRole("link", { name: "המשימות שלי" }).click();
  await expect(breadcrumb.getByText("המשימות שלי")).toHaveAttribute("aria-current", "page");
  await breadcrumb.getByRole("link").click();
  await expect(breadcrumb).toHaveCount(0);
  await expect(main.locator(".kh-desk-syllabus")).toBeVisible();
});

test("the course switcher has a visible label", async ({ page }) => {
  await page.goto("/courses/1");
  await expect(
    page.getByRole("navigation", { name: "הקורס" }).getByText("הקורסים שלי"),
  ).toBeVisible();
});

test("a failed background refresh keeps the list and shows the error and a retry above it", async ({
  page,
}) => {
  const course = await page.request.post("/api/courses", {
    data: { name: `קורס רענון ${Date.now()}`, code: "E2E", semester: "2027A" },
  });
  const { id } = await course.json();
  const title = "משימה שנשארת";
  await page.request.post(`/api/courses/${id}/tasks`, { data: { title } });
  await page.goto(`/courses/${id}/tasks`);
  const status = page.getByRole("combobox", { name: `סטטוס: ${title}` });
  await expect(status).toBeVisible();

  // Saving a status refetches the list; that refetch (and its one retry) fails.
  const failList = (url: URL) => url.pathname === `/api/courses/${id}/tasks`;
  await page.route(failList, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: BAD_GATEWAY, contentType: "text/html", body: "<html/>" })
      : route.continue(),
  );
  await status.click();
  await page.getByRole("option", { name: STATUS_LABEL.done }).click();

  const retry = page.getByRole("alert").getByRole("button", { name: "נסו שוב" });
  await expect(retry).toBeVisible();
  // The list stays as last loaded: the saved status shows only after a refresh succeeds.
  await expect(status).toHaveValue(STATUS_LABEL.todo);

  await page.unroute(failList);
  await retry.click();
  await expect(retry).toHaveCount(0);
  await page.getByRole("button", { name: "משימות שבוצעו (1)" }).click();
  await expect(status).toHaveValue(STATUS_LABEL.done);
});

test("a course that does not exist shows the not-found page instead of a retry", async ({
  page,
}) => {
  await page.goto("/courses/999999");
  await expect(page.getByText("העמוד לא נמצא")).toBeVisible();
  await expect(page.getByRole("button", { name: "נסו שוב" })).toHaveCount(0);
});

/** A phone screen width. */
const PHONE = { width: 390, height: 844 };

test("home is the Control Center: course cards over missions and calendar", async ({ page }) => {
  await page.setViewportSize(WIDE_SCREEN);
  await page.goto("/");
  await expect(page).toHaveURL("/");
  const cards = page.getByRole("region", { name: "הקורסים שלי" });
  await expect(cards.getByRole("link").first()).toHaveCSS("border-radius", /^[1-9]/);
  const focus = await page.locator(".kh-home-focus").boundingBox();
  const calendar = await page.getByRole("region", { name: "לוח שנה ומשימות" }).boundingBox();
  const grid = await cards.boundingBox();
  if (!focus || !calendar || !grid) throw new Error("layout boxes missing");
  // RTL 2-column board: focus aligns with the start (right) edge, calendar with the end (left).
  expect(Math.abs(focus.x + focus.width - (grid.x + grid.width))).toBeLessThanOrEqual(1);
  expect(Math.abs(calendar.x - grid.x)).toBeLessThanOrEqual(1);
});

test("on a phone the course Desk fits with no calendar rail", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/courses/1");
  await expect(page.getByRole("region", { name: "הצעד הבא" })).toBeVisible();
  await expect(page.getByRole("region", { name: "לוח שנה ומשימות" })).toHaveCount(0);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
