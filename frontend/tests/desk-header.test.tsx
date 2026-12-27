/**
 * The Desk header: the syllabus button follows what was uploaded, and the semester reads once.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { MATERIAL_KIND } from "../src/api/generated";
import { ROUTES } from "../src/config/constants";
import { COURSE, MATERIAL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const SYLLABUS = { ...MATERIAL, id: 7, kind: MATERIAL_KIND.SYLLABUS, filename: "syllabus.pdf" };
const PAST_EXAM = { ...MATERIAL, id: 8, kind: MATERIAL_KIND.PAST_EXAM, filename: "exam.pdf" };

describe("Desk syllabus button", () => {
  it("opens the uploaded syllabus itself", async () => {
    serveFrame();
    server.use(
      http.get(apiUrl(`/courses/${COURSE.id}/materials`), () =>
        HttpResponse.json([PAST_EXAM, SYLLABUS]),
      ),
      http.get(apiUrl(`/materials/${SYLLABUS.id}`), () =>
        HttpResponse.json({ ...SYLLABUS, text: "נושאי הקורס: שכבות ובדיקות" }),
      ),
    );
    const { router } = renderRoute(ROUTES.course(COURSE.id));
    const button = await screen.findByRole("button", { name: "סילבוס" });
    await expect.poll(() => button.hasAttribute("disabled")).toBe(false);
    await userEvent.click(button);
    const dialog = await screen.findByRole("dialog", { name: "syllabus.pdf" });
    expect(await within(dialog).findByText("נושאי הקורס: שכבות ובדיקות")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(ROUTES.course(COURSE.id));
  });

  it("asks for an upload beside the countdown when the course has no syllabus", async () => {
    serveFrame();
    server.use(
      http.get(apiUrl(`/courses/${COURSE.id}/materials`), () => HttpResponse.json([PAST_EXAM])),
    );
    renderRoute(ROUTES.course(COURSE.id));
    const link = await screen.findByRole("link", { name: "העלאת סילבוס" });
    expect(link).toHaveAttribute("href", ROUTES.section(COURSE.id, "materials"));
    const meta = link.closest(".kh-desk-head-meta");
    if (!(meta instanceof HTMLElement)) throw new Error("expected the link in the header");
    expect(within(meta).getByLabelText("ספירה לאחור למבחן")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "סילבוס" })).not.toBeInTheDocument();
  });
});

describe("Desk semester", () => {
  it.each([
    { semester: "2027A", shown: "סמסטר 2027A" },
    { semester: "סמסטר א'", shown: "סמסטר א'" },
  ])("shows $semester as $shown", async ({ semester, shown }) => {
    serveFrame({ courses: [{ ...COURSE, semester }] });
    renderRoute(ROUTES.course(COURSE.id));
    await screen.findByRole("heading", { level: 1, name: COURSE.name });
    const facts = document.querySelector(".kh-desk-head .kh-facts > span");
    expect(facts?.textContent).toBe(shown);
  });
});
