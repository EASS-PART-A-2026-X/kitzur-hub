/**
 * The seeded "אלגוריתמים 1" demo course, as the specs use it.
 *
 * Nothing in it is analyzed on a fresh database, so a spec that needs a summary asks for one here.
 * Every spec shares one lecture: the backend limits analyses per hour.
 */
import { expect, type Page } from "@playwright/test";

const DESKTOP = { width: 1440, height: 900 };
/** The offline analysis runs three AI stages; give it room on a slow machine. */
export const ANALYSIS_TIMEOUT_MS = 60_000;
const COURSE_CODE = "ALG-101";
/** The semester's review lecture: it has the most exam hints of the course. */
export const REVIEW_LECTURE = /אלגוריתמים 1 שיעור 12:/;
/** A lecture no spec analyzes, for the states before an analysis. */
export const UNANALYZED_LECTURE = /אלגוריתמים 1 שיעור 2:/;
/** Enough cards for a practice session, inside what one click can ask for. */
const CARDS = 5;

/** A row of an API list, as far as this helper reads it. */
type Row = { id: number; code?: string; title?: string };

/**
 * Find one row of an API list.
 *
 * @param page Playwright page.
 * @param path The list's path.
 * @param matches Picks the row.
 * @returns The row's id.
 */
async function findId(page: Page, path: string, matches: (row: Row) => boolean): Promise<number> {
  const rows: Row[] = await (await page.request.get(path)).json();
  const id = rows.find(matches)?.id;
  if (id === undefined) throw new Error(`The seed has no matching row in ${path}`);
  return id;
}

/**
 * Start a job and wait until it is done.
 *
 * @param page Playwright page.
 * @param path The path that queues the job.
 * @param data The request body.
 */
async function runJob(page: Page, path: string, data?: object) {
  const queued = await page.request.post(path, { data });
  expect(queued.ok()).toBe(true);
  const { id } = await queued.json();
  await expect
    .poll(async () => (await (await page.request.get(`/api/jobs/${id}`)).json()).status, {
      timeout: ANALYSIS_TIMEOUT_MS,
    })
    .toBe("done");
}

/**
 * Make sure the review lecture has a summary, radar hits and practice cards.
 *
 * @param page Playwright page.
 */
export async function ensureReviewAnalyzed(page: Page) {
  const courseId = await findId(page, "/api/courses", (row) => row.code === COURSE_CODE);
  const lectureId = await findId(page, `/api/courses/${courseId}/lectures`, (row) =>
    REVIEW_LECTURE.test(row.title ?? ""),
  );
  const saved = await (await page.request.get(`/api/lectures/${lectureId}/analysis`)).json();
  if (saved.summary === null) await runJob(page, `/api/lectures/${lectureId}/analyze`);
  const cards = await page.request.get(
    `/api/courses/${courseId}/questions?lecture_id=${lectureId}`,
  );
  if ((await cards.json()).length === 0) {
    await runJob(page, `/api/courses/${courseId}/practice/generate`, {
      lecture_id: lectureId,
      count: CARDS,
    });
  }
}

/**
 * Switch to the demo course and open one of its sections, at desktop width.
 *
 * @param page Playwright page.
 * @param section The section's side column link name.
 */
export async function openDemoSection(page: Page, section: string) {
  await page.setViewportSize(DESKTOP);
  await page.goto("/");
  await page.getByRole("button", { name: "החלפת קורס" }).click();
  await page.getByRole("menuitem", { name: /אלגוריתמים 1/ }).click();
  await page
    .getByRole("navigation", { name: "הקורס" })
    .getByRole("link", { name: section, exact: true })
    .click();
}

/**
 * Open a lecture of the demo course from its lectures page.
 *
 * @param page Playwright page.
 * @param title The lecture's title.
 */
export async function openDemoLecture(page: Page, title: RegExp) {
  await openDemoSection(page, "הרצאות");
  await page
    .getByRole("list", { name: "רשימת ההרצאות" })
    .getByRole("link", { name: title })
    .click();
  await expect(page).toHaveURL(/\/courses\/\d+\/lectures\/\d+$/);
}

/**
 * Start practicing the review lecture's own choice cards.
 *
 * @param page Playwright page.
 */
export async function openReviewCards(page: Page) {
  await ensureReviewAnalyzed(page);
  await openDemoSection(page, "תרגול");
  await page.getByRole("button", { name: "תרגול שאלות קיימות" }).click();
  await page.getByRole("combobox", { name: "הרצאה" }).click();
  await page.getByRole("option", { name: REVIEW_LECTURE }).click();
  await page.getByRole("radiogroup", { name: "סוג תשובה" }).getByText("בחירה").click();
  await page.getByRole("button", { name: "התחלת תרגול" }).click();
}
