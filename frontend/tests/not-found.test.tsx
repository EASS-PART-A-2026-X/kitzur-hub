/**
 * Not-found pages keep the product frame: HomeSidebar outside a course, CourseSidebar inside one.
 */
import { screen, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { ROUTES } from "../src/config/constants";
import { COURSE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

describe("Not-found frames", () => {
  it("renders a top-level unknown URL inside the HomeSidebar frame with BrandMark", async () => {
    serveFrame();
    const { container } = renderRoute("/no/such/page");
    expect(await screen.findByRole("heading", { level: 1, name: "העמוד לא נמצא" })).toBeVisible();
    expect(container.querySelector("main svg.kh-brand-mark")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "ניווט ראשי" });
    expect(within(nav).getByRole("link", { name: "KitzurHub" })).toHaveAttribute(
      "href",
      ROUTES.home,
    );
    expect(within(nav).getByRole("link", { name: "הקורסים שלי" })).toHaveAttribute(
      "href",
      ROUTES.home,
    );
  });

  it("renders a missing course URL inside the HomeSidebar frame", async () => {
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/99"), () =>
        HttpResponse.json({ detail: "Course 99 not found" }, { status: 404 }),
      ),
    );
    renderRoute("/courses/99");
    expect(await screen.findByRole("heading", { level: 1, name: "העמוד לא נמצא" })).toBeVisible();
    expect(screen.getByRole("navigation", { name: "ניווט ראשי" })).toBeInTheDocument();
  });

  it("keeps the course sidebar when an unknown path is inside an existing course", async () => {
    serveFrame();
    renderRoute(`/courses/${COURSE.id}/no-such-section`);
    expect(await screen.findByRole("heading", { level: 1, name: "העמוד לא נמצא" })).toBeVisible();
    const nav = screen.getByRole("navigation", { name: "הקורס" });
    expect(within(nav).getByRole("link", { name: "ראשי" })).toHaveAttribute(
      "href",
      ROUTES.course(COURSE.id),
    );
  });
});
