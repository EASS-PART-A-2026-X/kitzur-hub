/**
 * The app frame: where "/" lands, the course side column, course switching and the Desk actions.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import type { Course, Lecture } from "../src/api/types";
import { ROUTES, STORAGE_KEYS } from "../src/config/constants";
import { COURSE, LECTURE, LECTURE_DETAIL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const OTHER: Course = { ...COURSE, id: 2, name: "אלגוריתמים 1", code: "ALG1" };

/** The course side column. */
const sideColumn = () => screen.findByRole("navigation", { name: "הקורס" });

describe("Home redirect", () => {
  it("opens the last visited course", async () => {
    localStorage.setItem(STORAGE_KEYS.lastCourse, "2");
    serveFrame({ courses: [COURSE, OTHER] });
    const { router } = renderRoute("/");
    expect(await screen.findByRole("heading", { level: 1, name: OTHER.name })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/courses/2");
  });

  it("falls back to the first course when the stored one is gone", async () => {
    localStorage.setItem(STORAGE_KEYS.lastCourse, "9");
    serveFrame({ courses: [COURSE, OTHER] });
    const { router } = renderRoute("/");
    expect(await screen.findByRole("heading", { level: 1, name: COURSE.name })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/courses/1");
    expect(localStorage.getItem(STORAGE_KEYS.lastCourse)).toBe("1");
  });

  it("shows the first-course start when there are no courses", async () => {
    serveFrame({ courses: [] });
    const { router } = renderRoute("/");
    expect(await screen.findByText(/צרו קורס ראשון/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "קורס חדש" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
  });

  it("shows a server-down message and recovers after retry", async () => {
    let up = false;
    serveFrame();
    server.use(
      http.get(apiUrl("/courses"), () => (up ? HttpResponse.json([COURSE]) : HttpResponse.error())),
    );
    renderRoute("/");
    expect(await screen.findByRole("alert", {}, { timeout: 4000 })).toHaveTextContent(
      "השרת לא זמין",
    );
    up = true;
    await userEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
    expect(await screen.findByRole("heading", { level: 1, name: COURSE.name })).toBeInTheDocument();
  });

  it("creates the first course and opens it", async () => {
    let created: unknown = null;
    const created7 = { ...COURSE, id: 7, name: "EASS" };
    serveFrame({ courses: [] });
    serveFrame({ courses: [created7] });
    server.use(
      http.get(apiUrl("/courses"), () => HttpResponse.json(created ? [created7] : [])),
      http.post(apiUrl("/courses"), async ({ request }) => {
        created = await request.json();
        return HttpResponse.json(created7, { status: 201 });
      }),
    );
    renderRoute("/");
    await userEvent.click(await screen.findByRole("button", { name: "קורס חדש" }));
    await userEvent.type(screen.getByLabelText(/שם הקורס/), "EASS");
    await userEvent.type(screen.getByLabelText(/קוד קורס/), "EASS");
    await userEvent.type(screen.getByLabelText(/סמסטר/), "2027A");
    await userEvent.click(screen.getByRole("button", { name: "יצירה" }));
    expect(await screen.findByRole("heading", { level: 1, name: "EASS" })).toBeInTheDocument();
    expect(created).toEqual({ name: "EASS", code: "EASS", semester: "2027A", exam_date: null });
  });

  it("puts server validation errors under the matching field", async () => {
    serveFrame({ courses: [] });
    server.use(
      http.post(apiUrl("/courses"), () =>
        HttpResponse.json(
          { detail: [{ type: "string_too_long", loc: ["body", "code"], ctx: { max_length: 20 } }] },
          { status: 422 },
        ),
      ),
    );
    renderRoute("/");
    await userEvent.click(await screen.findByRole("button", { name: "קורס חדש" }));
    await userEvent.type(screen.getByLabelText(/שם הקורס/), "x");
    await userEvent.type(screen.getByLabelText(/קוד קורס/), "x");
    await userEvent.type(screen.getByLabelText(/סמסטר/), "x");
    await userEvent.click(screen.getByRole("button", { name: "יצירה" }));
    expect(await screen.findByText("ארוך מדי (עד 20 תווים).")).toBeInTheDocument();
  });

  it("blocks an empty form before calling the server", async () => {
    serveFrame({ courses: [] });
    renderRoute("/");
    await userEvent.click(await screen.findByRole("button", { name: "קורס חדש" }));
    await userEvent.click(screen.getByRole("button", { name: "יצירה" }));
    expect(screen.getAllByText("שדה חובה.")).toHaveLength(3);
  });

  it("renders the not-found page for unknown URLs", async () => {
    renderRoute("/no/such/page");
    expect(await screen.findByText("העמוד לא נמצא")).toBeInTheDocument();
  });
});

describe("Course side column", () => {
  const SEVEN: Lecture = { ...LECTURE, id: 7, title: "שיעור 7: תכנון דינמי" };
  const EIGHT: Lecture = { ...LECTURE, id: 8, title: "Intro to React Hooks and Effects" };

  it("links to the system status page", async () => {
    serveFrame();
    renderRoute("/courses/1");
    const nav = await sideColumn();
    expect(within(nav).getByRole("link", { name: "מצב המערכת" })).toHaveAttribute(
      "href",
      ROUTES.status,
    );
  });

  it("lists lectures in the side column and marks the current one", async () => {
    serveFrame({ lectures: [SEVEN, EIGHT] });
    server.use(
      http.get(apiUrl("/lectures/7"), () =>
        HttpResponse.json({ ...LECTURE_DETAIL, id: 7, title: SEVEN.title }),
      ),
    );
    renderRoute("/courses/1/lectures/7");
    const nav = await sideColumn();
    const current = await within(nav).findByRole("link", { name: /תכנון דינמי/ });
    expect(current).toHaveAttribute("aria-current", "page");
    expect(current).toHaveAttribute("href", "/courses/1/lectures/7");
    expect(within(nav).getByRole("link", { name: /React Hooks/ })).not.toHaveAttribute(
      "aria-current",
    );
    expect(within(nav).getByRole("link", { name: "השולחן של הקורס" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("sets dir on lecture titles and truncates them", async () => {
    serveFrame({ lectures: [SEVEN, EIGHT] });
    renderRoute("/courses/1");
    const nav = await sideColumn();
    const english = await within(nav).findByText(EIGHT.title);
    expect(english).toHaveAttribute("dir", "ltr");
    expect(english).toHaveClass("kh-truncate");
    expect(within(nav).getByText(SEVEN.title)).toHaveAttribute("dir", "rtl");
  });

  it("imports a lecture from the side column", async () => {
    const lectures: Lecture[] = [];
    let sent = "";
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/lectures"), () => HttpResponse.json(lectures)),
      http.post(apiUrl("/courses/1/lectures/import"), async ({ request }) => {
        sent = await ((await request.formData()).get("file") as Blob).text();
        lectures.push(LECTURE);
        return HttpResponse.json(LECTURE, { status: 201 });
      }),
    );
    renderRoute("/courses/1");
    const nav = await sideColumn();
    await userEvent.click(within(nav).getByRole("button", { name: "הוספת הרצאה" }));
    const dialog = await screen.findByRole("dialog");
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(
      input,
      new File(["**[00:00:01] מרצה:** שלום"], "lecture.transcript.md", { type: "text/plain" }),
    );
    expect(await within(dialog).findByText(/יובא/)).toHaveTextContent("3 קטעים");
    expect(within(dialog).getByRole("link", { name: "פתיחה" })).toHaveAttribute(
      "href",
      "/courses/1/lectures/5",
    );
    expect(await within(nav).findByRole("link", { name: /HTTP/ })).toBeInTheDocument();
    expect(sent).toBe("**[00:00:01] מרצה:** שלום");
  });

  it("links the duplicate of an existing lecture and explains other failures", async () => {
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/lectures/import"), async ({ request }) => {
        const content = await ((await request.formData()).get("file") as Blob).text();
        return content === "%PDF"
          ? HttpResponse.json({ detail: "supported formats" }, { status: 415 })
          : HttpResponse.json({ detail: { message: "dup", lecture_id: 5 } }, { status: 409 });
      }),
    );
    renderRoute("/courses/1");
    await userEvent.click(within(await sideColumn()).getByRole("button", { name: "הוספת הרצאה" }));
    const dialog = await screen.findByRole("dialog");
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, [
      new File(["x"], "a.md", { type: "text/plain" }),
      new File(["%PDF"], "slides.pdf", { type: "text/plain" }),
    ]);
    expect(await within(dialog).findByText("הפריט כבר קיים.")).toBeInTheDocument();
    expect(await within(dialog).findByText("סוג הקובץ אינו נתמך.")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "פתיחה" })).toHaveAttribute(
      "href",
      "/courses/1/lectures/5",
    );
  });

  it("explains a file that is not a transcript", async () => {
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/lectures/import"), () =>
        HttpResponse.json({ detail: "no blocks found" }, { status: 422 }),
      ),
    );
    renderRoute("/courses/1");
    await userEvent.click(within(await sideColumn()).getByRole("button", { name: "הוספת הרצאה" }));
    const dialog = await screen.findByRole("dialog");
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, new File(["# just a heading"], "a.md", { type: "text/plain" }));
    expect(await within(dialog).findByText(/לא הצלחנו לעבד את התוכן/)).toBeInTheDocument();
  });

  it("explains a course with no lectures yet", async () => {
    serveFrame();
    renderRoute("/courses/1");
    expect(await within(await sideColumn()).findByText(/עוד אין הרצאות/)).toBeInTheDocument();
  });

  it("links the course sections and marks the open one", async () => {
    serveFrame();
    server.use(http.get(apiUrl("/courses/1/tasks"), () => HttpResponse.json([])));
    renderRoute("/courses/1/tasks");
    const nav = await sideColumn();
    expect(screen.getByRole("heading", { level: 1, name: "משימות" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "משימות" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: "חומרי קורס" })).toHaveAttribute(
      "href",
      "/courses/1/materials",
    );
    expect(within(nav).getByRole("link", { name: "תרגול" })).toHaveAttribute(
      "href",
      "/courses/1/practice",
    );
  });

  it("folds the lectures and sections behind one menu toggle on narrow screens", async () => {
    serveFrame({ lectures: [LECTURE] });
    server.use(http.get(apiUrl("/lectures/5"), () => HttpResponse.json(LECTURE_DETAIL)));
    renderRoute("/courses/1");
    const nav = await sideColumn();
    const toggle = within(nav).getByRole("button", { name: "תפריט הקורס" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const panel = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(panel).not.toBeNull();
    expect(panel).not.toHaveAttribute("data-open");
    expect(within(panel as HTMLElement).getByRole("link", { name: "משימות" })).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(panel).toHaveAttribute("data-open");
    // The course switcher and desk link stay outside the folded part.
    expect(panel).not.toContainElement(within(nav).getByRole("link", { name: "השולחן של הקורס" }));
    await userEvent.click(within(panel as HTMLElement).getByRole("link", { name: /HTTP/ }));
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("switches to another course from the course menu", async () => {
    serveFrame({ courses: [COURSE, OTHER] });
    const { router } = renderRoute("/courses/1");
    await userEvent.click(within(await sideColumn()).getByRole("button", { name: "החלפת קורס" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: new RegExp(OTHER.name) }));
    expect(await screen.findByRole("heading", { level: 1, name: OTHER.name })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/courses/2");
    expect(localStorage.getItem(STORAGE_KEYS.lastCourse)).toBe("2");
  });
});

describe("Course frame lifecycle", () => {
  it("does not carry upload results from one course into another", async () => {
    serveFrame({ courses: [COURSE, OTHER] });
    server.use(
      http.post(apiUrl("/courses/1/lectures/import"), () =>
        HttpResponse.json(LECTURE, { status: 201 }),
      ),
    );
    // Course 2 is visited first, so its data is cached and switching back renders at once.
    renderRoute("/courses/2");
    await userEvent.click(within(await sideColumn()).getByRole("button", { name: "החלפת קורס" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: new RegExp(COURSE.name) }));
    expect(await screen.findByRole("heading", { level: 1, name: COURSE.name })).toBeInTheDocument();
    await userEvent.click(within(await sideColumn()).getByRole("button", { name: "הוספת הרצאה" }));
    const dialog = await screen.findByRole("dialog");
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, new File(["x"], "a.md", { type: "text/plain" }));
    expect(await within(dialog).findByRole("link", { name: "פתיחה" })).toBeInTheDocument();

    await userEvent.click(within(await sideColumn()).getByRole("button", { name: "החלפת קורס" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: new RegExp(OTHER.name) }));
    expect(await screen.findByRole("heading", { level: 1, name: OTHER.name })).toBeInTheDocument();
    await userEvent.click(within(await sideColumn()).getByRole("button", { name: "הוספת הרצאה" }));
    const second = await screen.findByRole("dialog");
    expect(within(second).queryByRole("link", { name: "פתיחה" })).not.toBeInTheDocument();
  });

  it("offers the way home for a course id that does not exist", async () => {
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/99"), () =>
        HttpResponse.json({ detail: "Course 99 not found" }, { status: 404 }),
      ),
    );
    renderRoute("/courses/99");
    expect(await screen.findByRole("link", { name: "חזרה לדף הבית" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "נסו שוב" })).not.toBeInTheDocument();
  });

  it("keeps the frame and the open page when a background refetch fails", async () => {
    let failing = false;
    let failedGets = 0;
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1"), () => {
        if (!failing) return HttpResponse.json(COURSE);
        failedGets += 1;
        return HttpResponse.json({ detail: "boom" }, { status: 404 });
      }),
      http.patch(apiUrl("/courses/1"), () => {
        failing = true;
        return HttpResponse.json(COURSE);
      }),
    );
    renderRoute("/courses/1");
    await userEvent.click(await screen.findByRole("button", { name: "עריכה" }));
    await userEvent.click(screen.getByRole("button", { name: "שמירה" }));
    // Wait for the invalidated course query to refetch and fail.
    await waitFor(() => expect(failedGets).toBeGreaterThan(0));
    expect(screen.queryByRole("button", { name: "נסו שוב" })).not.toBeInTheDocument();
    expect(await sideColumn()).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: COURSE.name })).toBeInTheDocument();
  });
});

describe("Desk course actions", () => {
  it("edits the course", async () => {
    let patched: unknown = null;
    serveFrame();
    server.use(
      http.patch(apiUrl("/courses/1"), async ({ request }) => {
        patched = await request.json();
        return HttpResponse.json(COURSE);
      }),
    );
    renderRoute("/courses/1");
    await userEvent.click(await screen.findByRole("button", { name: "עריכה" }));
    const name = screen.getByLabelText(/שם הקורס/);
    await userEvent.clear(name);
    await userEvent.type(name, "EASS");
    await userEvent.click(screen.getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(patched).toMatchObject({ name: "EASS" }));
  });

  it("deletes the course after confirmation and opens the next one", async () => {
    let courses = [COURSE, OTHER];
    serveFrame({ courses });
    server.use(
      http.get(apiUrl("/courses"), () => HttpResponse.json(courses)),
      http.delete(apiUrl("/courses/1"), () => {
        courses = [OTHER];
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderRoute("/courses/1");
    await userEvent.click(await screen.findByRole("button", { name: "מחיקה" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    expect(await screen.findByRole("heading", { level: 1, name: OTHER.name })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/courses/2");
  });
});
