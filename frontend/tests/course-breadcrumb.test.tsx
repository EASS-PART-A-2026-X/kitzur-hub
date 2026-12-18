/**
 * The breadcrumb above course sub-pages: back to the course, then the current section.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { ROUTES } from "../src/config/constants";
import { COURSE, LECTURE, LECTURE_DETAIL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

/** The breadcrumb landmark. */
const breadcrumb = () => screen.findByRole("navigation", { name: "נתיב ניווט" });

describe("Course breadcrumb", () => {
  it("names the section and leads back to the course desk", async () => {
    serveFrame();
    const { router } = renderRoute(ROUTES.section(COURSE.id, "tasks"));
    const trail = await breadcrumb();
    expect(within(trail).getByText("המשימות שלי")).toHaveAttribute("aria-current", "page");
    const back = within(trail).getByRole("link", { name: COURSE.name });
    expect(back).toHaveAttribute("href", ROUTES.course(COURSE.id));
    expect(back).toHaveAttribute("title", "חזרה לקורס");
    await userEvent.click(back);
    expect(await screen.findByRole("heading", { level: 1, name: COURSE.name })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(ROUTES.course(COURSE.id));
    expect(screen.queryByRole("navigation", { name: "נתיב ניווט" })).not.toBeInTheDocument();
  });

  it("names a lecture page as the lectures", async () => {
    serveFrame({ lectures: [LECTURE] });
    server.use(
      http.get(apiUrl(`/lectures/${LECTURE.id}`), () => HttpResponse.json(LECTURE_DETAIL)),
    );
    renderRoute(ROUTES.lecture(COURSE.id, LECTURE.id));
    const trail = await breadcrumb();
    expect(within(trail).getByText("הרצאות")).toHaveAttribute("aria-current", "page");
  });

  it("stays off the desk", async () => {
    serveFrame();
    renderRoute(ROUTES.course(COURSE.id));
    expect(await screen.findByRole("heading", { level: 1, name: COURSE.name })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "נתיב ניווט" })).not.toBeInTheDocument();
  });
});
