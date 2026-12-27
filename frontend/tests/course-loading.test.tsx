/**
 * The app frame while a course is slow or fails, its keyboard path, and telling courses apart.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import type { Course } from "../src/api/types";
import { ROUTES } from "../src/config/constants";
import { COURSE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

// The "slow loading" note comes up at test speed.
vi.mock("../src/config/shell", async (original) => ({
  ...(await original<typeof import("../src/config/shell")>()),
  SLOW_LOADING_MS: 50,
}));

const RETRIES_DONE = { timeout: 4000 };
const TWIN: Course = { ...COURSE, id: 2, semester: "2028B" };

/** The course side column. */
const sideColumn = () => screen.findByRole("navigation", { name: "הקורס" });

describe("Course that does not load", () => {
  it("keeps the menu and offers home and system status when nothing answers", async () => {
    serveFrame();
    server.use(
      http.get(apiUrl("/courses"), () => new HttpResponse(null, { status: 500 })),
      http.get(apiUrl("/courses/1"), () => new HttpResponse(null, { status: 500 })),
    );
    renderRoute(ROUTES.section(1, "tasks"));
    await screen.findByRole("alert", {}, RETRIES_DONE);
    const nav = await sideColumn();
    expect(within(nav).getByRole("link", { name: "חומרי הקורס" })).toHaveAttribute(
      "href",
      ROUTES.section(1, "materials"),
    );
    const main = within(screen.getByRole("main"));
    expect(main.getByRole("heading", { level: 1, name: "המשימות שלי" })).toBeInTheDocument();
    expect(main.getByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    expect(main.getByRole("link", { name: "חזרה לדף הבית" })).toHaveAttribute("href", ROUTES.home);
    expect(main.getByRole("link", { name: "בדיקת מצב המערכת" })).toHaveAttribute(
      "href",
      ROUTES.status,
    );
  });

  it("opens the page from the course list when only the course request fails", async () => {
    serveFrame();
    server.use(http.get(apiUrl("/courses/1"), () => new HttpResponse(null, { status: 500 })));
    renderRoute(ROUTES.course(1));
    expect(await screen.findByRole("heading", { level: 1, name: COURSE.name })).toBeInTheDocument();
  });

  it("shows the menu and title at once, then says it is slow and asks again", async () => {
    let hanging = true;
    serveFrame();
    server.use(
      http.get(apiUrl("/courses"), () => delay("infinite")),
      http.get(apiUrl("/courses/1"), async () => {
        if (hanging) await delay("infinite");
        return HttpResponse.json(COURSE);
      }),
    );
    renderRoute(ROUTES.section(1, "tasks"));
    expect(await sideColumn()).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "המשימות שלי" })).toBeInTheDocument();
    expect(await screen.findByText("הטעינה לוקחת יותר זמן מהרגיל.")).toBeInTheDocument();
    hanging = false;
    await userEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
    expect(await screen.findByRole("navigation", { name: "נתיב ניווט" })).toBeInTheDocument();
  });
});

describe("Keyboard path", () => {
  it("starts with a skip link that moves focus to the page title", async () => {
    serveFrame();
    renderRoute(ROUTES.course(1));
    const title = await screen.findByRole("heading", { level: 1, name: COURSE.name });
    await userEvent.tab();
    expect(screen.getByRole("link", { name: "דילוג לתוכן" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(title).toHaveFocus();
  });

  it("moves focus to the new page's title after navigation", async () => {
    serveFrame();
    renderRoute(ROUTES.course(1));
    await userEvent.click(within(await sideColumn()).getByRole("link", { name: "המשימות שלי" }));
    const title = await screen.findByRole("heading", { level: 1, name: "המשימות שלי" });
    await waitFor(() => expect(title).toHaveFocus());
  });
});

describe("Courses that look the same", () => {
  it("lists code and semester in the course switcher", async () => {
    serveFrame({ courses: [COURSE, TWIN] });
    renderRoute(ROUTES.course(1));
    await userEvent.click(within(await sideColumn()).getByRole("button", { name: /החלפת קורס/ }));
    const item = await screen.findByRole("menuitem", { name: new RegExp(TWIN.name) });
    expect(item).toHaveTextContent(TWIN.code);
    expect(item).toHaveTextContent(TWIN.semester);
  });

  it("warns about a code that already exists, without blocking", async () => {
    serveFrame();
    renderRoute(ROUTES.home);
    const main = await screen.findByRole("main");
    await userEvent.click(await within(main).findByRole("button", { name: "קורס חדש" }));
    await userEvent.type(await screen.findByLabelText(/קוד קורס/), COURSE.code.toLowerCase());
    expect(screen.getByText(/קוד הקורס הזה כבר קיים אצלכם/)).toHaveTextContent(COURSE.name);
    expect(screen.getByRole("button", { name: "יצירה" })).toBeEnabled();
  });
});
