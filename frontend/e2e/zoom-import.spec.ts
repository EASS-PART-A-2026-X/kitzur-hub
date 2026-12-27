/// <reference lib="dom" />
/**
 * The Zoom import flow in a real browser: the bookmarklet runs on a fake HIT Zoom recording page
 * (served by Playwright, no network), opens the import page with the transcript in the URL
 * fragment, and the lecture is imported into a fresh course on the real backend.
 */
import { type BrowserContext, expect, type Page, test } from "@playwright/test";

const ZOOM_ORIGIN = "https://hit-ac-il.zoom.us";
const RECORDING_PAGE = `${ZOOM_ORIGIN}/rec/play/e2e-recording`;
const FILE_ID = "e2e-file";
const TOPIC = "EASS שיעור Zoom";
const BOOKMARKLET = "שליחה ל-KitzurHub";
const SCHEME = "javascript:";

/** The play-info reply, with a signed video URL and user ids the bookmarklet must drop. */
const PLAY_INFO = {
  result: {
    meet: { topic: TOPIC, meetingStartTimeStr: "Dec 14, 2026 05:00 PM" },
    duration: 3600,
    viewMp4Url: `${ZOOM_ORIGIN}/replay/secret.mp4?sig=1`,
    transcriptList: [
      {
        ts: "00:00:01.000",
        end_ts: "00:00:04.000",
        username: "Lecturer",
        userId: "U1",
        text: "שלום לכולם",
      },
      {
        ts: "00:00:05.000",
        end_ts: "00:00:09.000",
        username: "Student",
        userId: "U2",
        text: "מה עם PATCH?",
      },
    ],
  },
};

/**
 * Create a course through the API.
 *
 * @param page Playwright page.
 * @returns The course's id and name.
 */
async function newCourse(page: Page) {
  const name = `קורס Zoom ${Date.now()}`;
  const response = await page.request.post("/api/courses", {
    data: { name, code: "E2E", semester: "2027A" },
  });
  const { id } = await response.json();
  return { id: Number(id), name };
}

/**
 * Read the bookmarklet's code from the import page's install view.
 *
 * @param page Playwright page, already on the import page without a fragment.
 * @returns The JavaScript the bookmark runs.
 */
async function bookmarkletCode(page: Page) {
  const href = await page.getByRole("link", { name: BOOKMARKLET }).getAttribute("href");
  expect(href?.startsWith(SCHEME)).toBe(true);
  return decodeURIComponent(href?.slice(SCHEME.length) ?? "");
}

/**
 * Serve a fake HIT Zoom recording page and its play-info reply for the whole context.
 *
 * @param context Browser context.
 * @returns The URLs of the play-info requests the page made.
 */
async function fakeZoom(context: BrowserContext) {
  const infoRequests: string[] = [];
  await context.route(`${ZOOM_ORIGIN}/**`, (route) => {
    const url = route.request().url();
    if (url.includes("/nws/recording/1.0/play/info/")) {
      infoRequests.push(url);
      return route.fulfill({ json: PLAY_INFO });
    }
    return route.fulfill({
      contentType: "text/html",
      body: `<html><body><script>window.__data__ = { fileId: "${FILE_ID}" };</script></body></html>`,
    });
  });
  return infoRequests;
}

/**
 * Click the bookmark on the Zoom page and return the import tab it opens.
 *
 * @param zoomPage The fake recording page.
 * @param code The bookmarklet's code.
 * @returns The opened import page, after it read the fragment.
 */
async function sendFromZoom(zoomPage: Page, code: string) {
  const popup = zoomPage.waitForEvent("popup");
  // A bookmark runs its code as a classic script in the page.
  await zoomPage.addScriptTag({ content: code });
  const hub = await popup;
  await expect(hub.getByText("התמלול הגיע")).toBeVisible();
  return hub;
}

test("the Zoom bookmarklet hands a recording's transcript to a course", async ({
  page,
  context,
}) => {
  const course = await newCourse(page);
  const infoRequests = await fakeZoom(context);
  await page.goto("/import/zoom");
  await expect(page.getByText("גוררים את הכפתור לסרגל הסימניות")).toBeVisible();
  const code = await bookmarkletCode(page);

  const zoomPage = await context.newPage();
  await zoomPage.goto(RECORDING_PAGE);
  const hub = await sendFromZoom(zoomPage, code);
  expect(infoRequests).toEqual([`${ZOOM_ORIGIN}/nws/recording/1.0/play/info/${FILE_ID}`]);
  // The 100 KB fragment leaves the address bar once it was read.
  await expect.poll(() => new URL(hub.url()).hash).toBe("");
  await expect(hub.getByRole("heading", { name: TOPIC })).toBeVisible();
  await expect(hub.getByText(/שורות תמלול/)).toBeVisible();

  const target = hub.getByRole("combobox", { name: "לאיזה קורס לייבא" });
  await target.click();
  await hub.getByRole("option", { name: course.name }).click();
  await hub.getByRole("button", { name: "ייבוא ההרצאה" }).click();
  await expect(hub.getByRole("heading", { name: "ההרצאה יובאה בהצלחה" })).toBeVisible();
  await hub.getByRole("link", { name: "פתיחת ההרצאה" }).click();
  await expect(hub).toHaveURL(new RegExp(`/courses/${course.id}/lectures/\\d+$`));
  const lectureUrl = hub.url();

  // The same recording again opens the lecture that is already in the course.
  const again = await sendFromZoom(zoomPage, code);
  await again.getByRole("combobox", { name: "לאיזה קורס לייבא" }).click();
  await again.getByRole("option", { name: course.name }).click();
  await again.getByRole("button", { name: "ייבוא ההרצאה" }).click();
  await expect(again.getByRole("heading", { name: "ההרצאה כבר נמצאת בקורס" })).toBeVisible();
  await again.getByRole("link", { name: "פתיחת ההרצאה" }).click();
  await expect(again).toHaveURL(lectureUrl);
});

test("the bookmarklet run outside Zoom explains where it works", async ({ page }) => {
  await page.goto("/import/zoom");
  const code = await bookmarkletCode(page);
  const dialog = page.waitForEvent("dialog");
  // The app's CSP blocks an injected script tag; evaluate runs the code as a bookmark does.
  const run = page.evaluate(code);
  const shown = await dialog;
  expect(shown.message()).toContain("zoom.us");
  await shown.dismiss();
  await run;
  await expect(page).toHaveURL("/import/zoom");
});

test("a link without a readable transcript says so instead of the form", async ({ page }) => {
  await page.goto("/import/zoom#v1.not-a-transcript");
  await expect(page.getByText(/בקישור אין תמלול שאפשר לקרוא/)).toBeVisible();
  await expect(page.getByRole("button", { name: "ייבוא ההרצאה" })).toHaveCount(0);
});
