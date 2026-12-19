/**
 * The app frame: the first-course start on "/", the course side column, course switching and the
 * Desk actions.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import type { Course, Lecture } from "../src/api/types";
import { ROUTES } from "../src/config/constants";
import { STORAGE_KEYS } from "../src/config/storage";
import { COURSE, LECTURE, LECTURE_DETAIL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const OTHER: Course = { ...COURSE, id: 2, name: "אלגוריתמים 1", code: "ALG1" };

/** The course side column. */
const sideColumn = () => screen.findByRole("navigation", { name: "הקורס" });

describe("Home start", () => {
  it("shows the first-course start when there are no courses", async () => {
    serveFrame({ courses: [] });
    const { router } = renderRoute("/");
    expect(await screen.findByText(/צרו את הקורס הראשון/)).toBeInTheDocument();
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
      "אין חיבור לשרת",
    );
    up = true;
    await userEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
    expect(await screen.findByRole("link", { name: new RegExp(COURSE.name) })).toHaveAttribute(
      "href",
      ROUTES.course(COURSE.id),
    );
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

  it("links to the system status page", async () => {
    serveFrame();
    renderRoute("/courses/1");
    const nav = await sideColumn();
    expect(within(nav).getByRole("link", { name: "מצב המערכת" })).toHaveAttribute(
      "href",
      ROUTES.status,
    );
  });

  it("links to the lectures page and marks it on a lecture's own page", async () => {
    serveFrame({ lectures: [SEVEN] });
    server.use(
      http.get(apiUrl("/lectures/7"), () =>
        HttpResponse.json({ ...LECTURE_DETAIL, id: 7, title: SEVEN.title }),
      ),
    );
    renderRoute("/courses/1/lectures/7");
    const nav = await sideColumn();
    const lectures = within(nav).getByRole("link", { name: "הרצאות" });
    expect(lectures).toHaveAttribute("href", "/courses/1/lectures");
    expect(lectures).toHaveAttribute("aria-current", "page");
    // The sidebar no longer lists the lectures themselves.
    expect(within(nav).queryByRole("link", { name: /תכנון דינמי/ })).not.toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "דאשבורד הקורס" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("collapses to an icon rail and remembers it", async () => {
    serveFrame();
    renderRoute("/courses/1");
    const nav = await sideColumn();
    expect(nav).not.toHaveAttribute("data-collapsed");
    await userEvent.click(within(nav).getByRole("button", { name: "כיווץ התפריט" }));
    expect(nav).toHaveAttribute("data-collapsed");
    expect(localStorage.getItem(STORAGE_KEYS.sidebarCollapsed)).toBe("true");
    // Labels stay the links' accessible names in the rail.
    expect(within(nav).getByRole("link", { name: "המשימות שלי" })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "הרחבת התפריט" })).toBeInTheDocument();
    // The course can still be switched from the rail.
    expect(within(nav).getByRole("button", { name: "החלפת קורס" })).toBeInTheDocument();
  });

  it("starts collapsed from storage and ignores a stored value that is not a boolean", async () => {
    localStorage.setItem(STORAGE_KEYS.sidebarCollapsed, "true");
    serveFrame();
    const first = renderRoute("/courses/1");
    expect(await sideColumn()).toHaveAttribute("data-collapsed");
    first.unmount();
    localStorage.setItem(STORAGE_KEYS.sidebarCollapsed, '"yes"');
    renderRoute("/courses/1");
    expect(await sideColumn()).not.toHaveAttribute("data-collapsed");
  });

  it("lists the sidebar links in their three groups, in order", async () => {
    serveFrame();
    renderRoute("/courses/1");
    const nav = await sideColumn();
    const names = within(nav)
      .getAllByRole("link")
      .map((link) => link.textContent);
    const order = [
      "דאשבורד הקורס",
      "הרצאות",
      "יש לי שאלה",
      "תרגול",
      "הכנה למבחן",
      "המשימות שלי",
      "חומרי הקורס",
    ];
    expect(names.filter((name) => name !== null && order.includes(name))).toEqual(order);
    // A divider separates the three groups.
    expect(within(nav).getAllByRole("separator")).toHaveLength(2);
  });

  it("links the course sections and marks the open one", async () => {
    serveFrame();
    server.use(http.get(apiUrl("/courses/1/tasks"), () => HttpResponse.json([])));
    renderRoute("/courses/1/tasks");
    const nav = await sideColumn();
    expect(screen.getByRole("heading", { level: 1, name: "המשימות שלי" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "המשימות שלי" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: "חומרי הקורס" })).toHaveAttribute(
      "href",
      "/courses/1/materials",
    );
    expect(within(nav).getByRole("link", { name: "תרגול" })).toHaveAttribute(
      "href",
      "/courses/1/practice",
    );
  });

  it("folds the lectures and sections behind one menu toggle on narrow screens", async () => {
    serveFrame();
    renderRoute("/courses/1");
    const nav = await sideColumn();
    const toggle = within(nav).getByRole("button", { name: "תפריט הקורס" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const panel = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    if (!panel) throw new Error("the menu toggle controls no panel");
    expect(panel).not.toHaveAttribute("data-open");
    // The course switcher and desk link stay outside the folded part.
    expect(panel).not.toContainElement(within(nav).getByRole("link", { name: "דאשבורד הקורס" }));
    expect(within(panel).getByRole("link", { name: "מצב המערכת" })).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(panel).toHaveAttribute("data-open");
    await userEvent.click(within(panel).getByRole("link", { name: "הרצאות" }));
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
    await userEvent.click(within(await sideColumn()).getByRole("link", { name: "הרצאות" }));
    await userEvent.click((await screen.findAllByRole("button", { name: "הוספת הרצאה" }))[0]);
    const dialog = await screen.findByRole("dialog");
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, new File(["x"], "a.md", { type: "text/plain" }));
    expect(await within(dialog).findByRole("link", { name: "פתיחה" })).toBeInTheDocument();

    await userEvent.click(within(await sideColumn()).getByRole("button", { name: "החלפת קורס" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: new RegExp(OTHER.name) }));
    expect(await screen.findByRole("heading", { level: 1, name: OTHER.name })).toBeInTheDocument();
    await userEvent.click(within(await sideColumn()).getByRole("link", { name: "הרצאות" }));
    await userEvent.click((await screen.findAllByRole("button", { name: "הוספת הרצאה" }))[0]);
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
    await userEvent.click(
      await screen.findByRole("button", { name: `פעולות לקורס ${COURSE.name}` }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "עריכה" }));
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
    await userEvent.click(
      await screen.findByRole("button", { name: `פעולות לקורס ${COURSE.name}` }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "עריכה" }));
    const name = screen.getByLabelText(/שם הקורס/);
    await userEvent.clear(name);
    await userEvent.type(name, "EASS");
    await userEvent.click(screen.getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(patched).toMatchObject({ name: "EASS" }));
  });

  it("deletes the course after confirmation and returns to the Control Center", async () => {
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
    await userEvent.click(
      await screen.findByRole("button", { name: `פעולות לקורס ${COURSE.name}` }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "מחיקה" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "מרכז הבקרה" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(ROUTES.home);
    expect(await screen.findByRole("link", { name: new RegExp(OTHER.name) })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: new RegExp(COURSE.name) })).not.toBeInTheDocument();
  });
});
