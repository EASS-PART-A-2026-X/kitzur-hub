/**
 * The seeded "אלגוריתמים 1" demo course, as the specs use it.
 *
 * The setup project analyzes the shared review lecture once before parallel workers start; calls
 * here cache the resolved IDs per worker and jump straight to the target route.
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

/** Section labels mapped to their route segments under `/courses/:id/`. */
const SECTION_PATHS: Record<string, string> = {
  "הכנה למבחן": "exams",
  תרגול: "practice",
  הרצאות: "lectures",
  "המשימות שלי": "tasks",
  חומרים: "materials",
  שאלות: "ask",
};

/** A row of an API list, as far as this helper reads it. */
type Row = { id: number; code?: string; title?: string };

/** Per-worker cache of the seeded demo course id and its lectures, to skip repeated lookups. */
let cachedCourseId: number | null = null;
let cachedLectures: Row[] | null = null;
let reviewPrepared = false;

/**
 * Resolve and cache the seeded demo course's id.
 *
 * @param page Playwright page.
 * @returns The course id.
 */
async function demoCourseId(page: Page): Promise<number> {
  if (cachedCourseId !== null) return cachedCourseId;
  const rows: Row[] = await (await page.request.get("/api/courses")).json();
  const id = rows.find((row) => row.code === COURSE_CODE)?.id;
  if (id === undefined) throw new Error("The seed has no matching row in /api/courses");
  cachedCourseId = id;
  return id;
}

/**
 * Resolve and cache the seeded demo course's lecture rows.
 *
 * @param page Playwright page.
 * @returns The lectures of the demo course.
 */
async function demoLectures(page: Page): Promise<Row[]> {
  if (cachedLectures !== null) return cachedLectures;
  const courseId = await demoCourseId(page);
  cachedLectures = await (await page.request.get(`/api/courses/${courseId}/lectures`)).json();
  return cachedLectures ?? [];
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
      intervals: [50, 100, 200],
    })
    .toBe("done");
}

/**
 * Make sure the review lecture has a summary, radar hits and practice cards.
 *
 * @param page Playwright page.
 */
export async function ensureReviewAnalyzed(page: Page) {
  if (reviewPrepared) return;
  const courseId = await demoCourseId(page);
  const lectures = await demoLectures(page);
  const lectureId = lectures.find((row) => REVIEW_LECTURE.test(row.title ?? ""))?.id;
  if (lectureId === undefined) throw new Error("The seed has no matching review lecture");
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
  reviewPrepared = true;
}

/**
 * Open one section of the demo course at desktop width.
 *
 * @param page Playwright page.
 * @param section The section's side column link name.
 */
export async function openDemoSection(page: Page, section: string) {
  await page.setViewportSize(DESKTOP);
  const courseId = await demoCourseId(page);
  const segment = SECTION_PATHS[section];
  if (!segment) throw new Error(`Unknown demo section: ${section}`);
  await page.goto(`/courses/${courseId}/${segment}`);
}

/**
 * Open a lecture of the demo course directly by its seeded id.
 *
 * @param page Playwright page.
 * @param title The lecture's title.
 */
export async function openDemoLecture(page: Page, title: RegExp) {
  await page.setViewportSize(DESKTOP);
  const courseId = await demoCourseId(page);
  const lectures = await demoLectures(page);
  const lectureId = lectures.find((row) => title.test(row.title ?? ""))?.id;
  if (lectureId === undefined) throw new Error(`No demo lecture matching ${title}`);
  await page.goto(`/courses/${courseId}/lectures/${lectureId}`);
  await expect(page).toHaveURL(`/courses/${courseId}/lectures/${lectureId}`);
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
  await page.getByRole("combobox", { name: "על איזו הרצאה לתרגל?" }).click();
  await page.getByRole("option", { name: REVIEW_LECTURE }).click();
  await page.getByRole("radiogroup", { name: "סוג השאלות" }).getByText("שאלה אמריקאית").click();
  await page.getByRole("button", { name: "התחלת תרגול" }).click();
}
