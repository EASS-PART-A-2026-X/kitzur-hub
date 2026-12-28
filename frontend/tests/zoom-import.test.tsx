/**
 * The Zoom import page: install help without a transcript, and the import with one.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ROUTES } from "../src/config/constants";
import { ZOOM_HANDOFF } from "../src/config/zoomHandoff";
import { captureZoomTranscript } from "../src/lib/zoomBookmarklet";
import { COURSE, LECTURE, LECTURE_DETAIL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";
import { fakeZoomPage, ZOOM_INFO } from "./zoom";

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

const NO_MESSAGES = { notZoom: "", noId: "", failed: "", noTranscript: "", tooLong: "" };

/**
 * Run the bookmarklet on a fake Zoom page and return the import page URL it opens.
 *
 * @returns The path and fragment of the import page.
 */
async function handoffPath(): Promise<string> {
  const zoom = fakeZoomPage({ data: { fileId: "a" } });
  const hubUrl = `http://localhost:3000${ROUTES.zoomImport}`;
  await captureZoomTranscript({ hubUrl, handoff: ZOOM_HANDOFF, messages: NO_MESSAGES }, zoom.page);
  const url = new URL(zoom.tab.location.href);
  return `${url.pathname}${url.hash}`;
}

/** Report a touch or phone screen, where the page offers file upload. */
function showTouchScreen() {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: query.includes("pointer: coarse") || query.includes("max-width: 52.5em"),
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList,
  );
}

describe("Zoom import page", () => {
  it("explains the bookmark and offers it to drag when no transcript arrived", async () => {
    serveFrame();
    renderRoute(ROUTES.zoomImport);
    await screen.findByRole("heading", { level: 1, name: "ייבוא תמלולים מ-Zoom" });
    const nav = screen.getByRole("navigation", { name: "ניווט ראשי" });
    expect(within(nav).getByRole("link", { name: "KitzurHub" })).toHaveAttribute(
      "href",
      ROUTES.home,
    );
    const bookmark = await screen.findByRole("link", { name: "שליחה ל-KitzurHub" });
    expect(bookmark.getAttribute("href")?.startsWith(ZOOM_HANDOFF.SCHEME)).toBe(true);
    expect(screen.getByText("התקנה, פעם אחת")).toBeInTheDocument();
    expect(screen.getByText("שימוש, בכל הרצאה")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^הדגמה: גוררים/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "חזרה לדף הבית" })).toHaveAttribute(
      "href",
      ROUTES.home,
    );
  });

  it("replaces desktop bookmark steps with file upload and a computer note on touch or phone width", async () => {
    showTouchScreen();
    const imported = { ...LECTURE, id: 12 };
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/lectures/import"), () =>
        HttpResponse.json(imported, { status: 201 }),
      ),
    );

    renderRoute(ROUTES.zoomImport);
    await screen.findByRole("heading", { level: 1, name: "ייבוא תמלולים מ-Zoom" });
    expect(screen.queryByText(/Ctrl\+Shift\+B/)).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /^הדגמה: גוררים/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "שליחה ל-KitzurHub" })).not.toBeInTheDocument();
    expect(await screen.findByText(/זמין ממחשב/)).toBeInTheDocument();

    const input = document.querySelector<HTMLInputElement>(
      'input[type="file"]',
    ) as HTMLInputElement;
    await userEvent.upload(input, new File(["00:00:01 שלום"], "lec.md", { type: "text/plain" }));
    expect(await screen.findByRole("link", { name: "פתיחה" })).toHaveAttribute(
      "href",
      ROUTES.lecture(1, 12),
    );
  });

  it("keeps waiting files, and links, in the course they were dropped for", async () => {
    showTouchScreen();
    serveFrame({ courses: [COURSE, { ...COURSE, id: 2, name: "אלגוריתמים 1" }] });
    let release = () => {};
    const firstReply = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sentTo: unknown[] = [];
    server.use(
      http.post(apiUrl("/courses/:courseId/lectures/import"), async ({ params }) => {
        sentTo.push(params.courseId);
        if (sentTo.length > 1) return HttpResponse.json({ ...LECTURE, id: 12 }, { status: 201 });
        await firstReply;
        return HttpResponse.json({ detail: { lecture_id: 5 } }, { status: 409 });
      }),
    );
    renderRoute(ROUTES.zoomImport);
    const course = await screen.findByRole("combobox", { name: "לאיזה קורס לייבא" });
    const input = document.querySelector<HTMLInputElement>(
      'input[type="file"]',
    ) as HTMLInputElement;
    await userEvent.upload(input, [new File(["a"], "a.md"), new File(["b"], "b.md")]);
    await waitFor(() => expect(sentTo).toHaveLength(1));
    await userEvent.click(course);
    await userEvent.click(await screen.findByRole("option", { name: "אלגוריתמים 1" }));
    release();
    await waitFor(() => expect(screen.getAllByRole("link", { name: "פתיחה" })).toHaveLength(2));
    expect(sentTo).toEqual(["1", "1"]);
    expect(
      screen.getAllByRole("link", { name: "פתיחה" }).map((link) => link.getAttribute("href")),
    ).toEqual([ROUTES.lecture(1, 5), ROUTES.lecture(1, 12)]);
  });

  it("retries a failed file in the course it was dropped for", async () => {
    showTouchScreen();
    serveFrame({ courses: [COURSE, { ...COURSE, id: 2, name: "אלגוריתמים 1" }] });
    const sentTo: unknown[] = [];
    server.use(
      http.post(apiUrl("/courses/:courseId/lectures/import"), ({ params }) => {
        sentTo.push(params.courseId);
        return sentTo.length === 1
          ? HttpResponse.json({ detail: "boom" }, { status: 500 })
          : HttpResponse.json({ detail: { lecture_id: 5 } }, { status: 409 });
      }),
    );
    renderRoute(ROUTES.zoomImport);
    const course = await screen.findByRole("combobox", { name: "לאיזה קורס לייבא" });
    const input = document.querySelector<HTMLInputElement>(
      'input[type="file"]',
    ) as HTMLInputElement;
    await userEvent.upload(input, new File(["a"], "a.md"));
    const retry = await screen.findByRole("button", { name: "נסו שוב: a.md" });
    await userEvent.click(course);
    await userEvent.click(await screen.findByRole("option", { name: "אלגוריתמים 1" }));
    await userEvent.click(retry);
    expect(await screen.findByRole("link", { name: "פתיחה" })).toHaveAttribute(
      "href",
      ROUTES.lecture(1, 5),
    );
    expect(sentTo).toEqual(["1", "1"]);
  });

  it("imports a handed-off transcript into the course, confirms it and leads to the lecture", async () => {
    const imported = { ...LECTURE, id: 9 };
    let sent: unknown = null;
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/lectures/import"), async ({ request }) => {
        sent = JSON.parse(await ((await request.formData()).get("file") as Blob).text());
        return HttpResponse.json(imported, { status: 201 });
      }),
      http.get(apiUrl("/lectures/9"), () => HttpResponse.json({ ...LECTURE_DETAIL, id: 9 })),
    );
    const { router } = renderRoute(await handoffPath());
    expect(await screen.findByText("שתי שורות תמלול")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "התמלול הגיע בהצלחה" })).toBeInTheDocument();
    expect(screen.getByText("14.12.2026")).toBeInTheDocument();
    expect(screen.getByText("משך 1:00:00")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.hash).toBe(""));
    await userEvent.click(screen.getByRole("button", { name: "ייבוא ההרצאה" }));
    expect(await screen.findByRole("heading", { name: "ההרצאה יובאה בהצלחה" })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "ייבוא ההרצאה" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "לכל ההרצאות בקורס" })).toHaveAttribute(
      "href",
      ROUTES.lectures(1),
    );
    await userEvent.click(screen.getByRole("link", { name: "פתיחת ההרצאה" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(ROUTES.lecture(1, 9)));
    expect(sent).toMatchObject({ result: { meet: { topic: ZOOM_INFO.result.meet.topic } } });
  });

  it("says so and leads to the existing lecture when the transcript was imported before", async () => {
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/lectures/import"), () =>
        HttpResponse.json({ detail: { lecture_id: 5 } }, { status: 409 }),
      ),
      http.get(apiUrl("/lectures/5"), () => HttpResponse.json(LECTURE_DETAIL)),
    );
    const { router } = renderRoute(await handoffPath());
    await userEvent.click(await screen.findByRole("button", { name: "ייבוא ההרצאה" }));
    await screen.findByRole("heading", { name: "ההרצאה כבר נמצאת בקורס" });
    await userEvent.click(screen.getByRole("link", { name: "פתיחת ההרצאה" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(ROUTES.lecture(1, 5)));
  });

  it("offers a file upload and the setup steps when the link holds no transcript", async () => {
    serveFrame();
    renderRoute(`${ROUTES.zoomImport}#${ZOOM_HANDOFF.PREFIX}garbage`);
    expect(await screen.findByText(/בקישור אין תמלול/)).toHaveAttribute("role", "alert");
    await userEvent.click(screen.getByRole("button", { name: "העלאת קובץ תמלול" }));
    expect(await screen.findByRole("combobox", { name: "לאיזה קורס לייבא" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "צעדי ההתקנה" }));
    expect(screen.getByRole("link", { name: "שליחה ל-KitzurHub" })).toBeInTheDocument();
  });

  it("tells a click on the bookmark to drag it instead", async () => {
    serveFrame();
    renderRoute(ROUTES.zoomImport);
    const bookmark = await screen.findByRole("link", { name: "שליחה ל-KitzurHub" });
    expect(screen.queryByText(/לא לוחצים כאן/)).not.toBeInTheDocument();
    await userEvent.click(bookmark);
    expect(screen.getByText("גוררים לסרגל הסימניות, לא לוחצים כאן")).toBeInTheDocument();
    // The hint stays out of the link, whose text names the saved bookmark.
    expect(bookmark).toHaveTextContent(/^שליחה ל-KitzurHub$/);
  });

  it("keeps the course menu and that course when opened from a course", async () => {
    showTouchScreen();
    const other = { ...COURSE, id: 2, name: "אלגוריתמים 1" };
    serveFrame({ courses: [COURSE, other] });
    renderRoute(ROUTES.lectures(other.id));
    const main = await screen.findByRole("main");
    await userEvent.click(await within(main).findByRole("link", { name: "ייבוא מ-Zoom" }));
    await screen.findByRole("heading", { level: 1, name: "ייבוא תמלולים מ-Zoom" });
    const nav = screen.getByRole("navigation", { name: "הקורס" });
    expect(within(nav).getByRole("link", { name: "חומרי הקורס" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "לאיזה קורס לייבא" })).toHaveValue(other.name);
    expect(
      within(screen.getByRole("main")).getByRole("link", { name: "חזרה לקורס" }),
    ).toHaveAttribute("href", ROUTES.course(other.id));
  });

  it("lets a zero-course user create a course inline without losing the handed-off transcript", async () => {
    let courses: (typeof COURSE)[] = [];
    serveFrame({ courses: [] });
    server.use(
      http.get(apiUrl("/courses"), () => HttpResponse.json(courses)),
      http.post(apiUrl("/courses"), () => {
        courses = [COURSE];
        return HttpResponse.json(COURSE, { status: 201 });
      }),
    );
    renderRoute(await handoffPath());
    await userEvent.click(await screen.findByRole("button", { name: "יצירת קורס" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/שם הקורס/), COURSE.name);
    await userEvent.type(within(dialog).getByLabelText(/קוד קורס/), COURSE.code);
    await userEvent.type(within(dialog).getByLabelText(/סמסטר/), COURSE.semester);
    await userEvent.click(within(dialog).getByRole("button", { name: "יצירה" }));
    expect(await screen.findByRole("heading", { name: "התמלול הגיע בהצלחה" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ייבוא ההרצאה" })).toBeInTheDocument();
  });
});
