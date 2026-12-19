/**
 * The Course Dashboard on the Desk: stat strip, tools hub, syllabus button and lecture table.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { COURSE_SECTIONS, ROUTES } from "../src/config/constants";
import { COURSE, LECTURE, MATERIAL, TASK } from "./fixtures";
import { MOCK_EXAM_SUMMARY } from "./mockExamFixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

/**
 * Find one stat card link by its label.
 *
 * @param label The card's small label, which names the link.
 * @returns The card link.
 */
async function statCard(label: string) {
  const strip = (await screen.findByRole("link", { name: "משימות פתוחות" })).closest("ul");
  if (!strip) throw new Error("the stat cards sit outside a list");
  return within(strip).getByRole("link", { name: label });
}

describe("Course Dashboard", () => {
  it("counts lectures, open tasks, materials and mock exams, each card a link", async () => {
    serveFrame({
      lectures: [LECTURE],
      tasks: [TASK, { ...TASK, id: 2, title: "הגשה שהסתיימה", status: "done" }],
    });
    server.use(
      http.get(apiUrl("/courses/1/materials"), () =>
        HttpResponse.json([MATERIAL, { ...MATERIAL, id: 4, filename: "exam.pdf" }]),
      ),
    );
    renderRoute(ROUTES.course(COURSE.id));

    const lectures = await statCard("הרצאות");
    expect(lectures).toHaveAttribute("href", ROUTES.lectures(COURSE.id));
    expect(await within(lectures).findByText("1")).toBeInTheDocument();
    const tasks = await statCard("משימות פתוחות");
    expect(tasks).toHaveAttribute("href", ROUTES.section(COURSE.id, "tasks"));
    expect(await within(tasks).findByText("1")).toBeInTheDocument();
    const materials = await statCard("חומרי קורס");
    expect(materials).toHaveAttribute("href", ROUTES.section(COURSE.id, "materials"));
    expect(await within(materials).findByText("2 קבצים")).toBeInTheDocument();
    const exams = await statCard("מבחנים לדוגמה");
    expect(exams).toHaveAttribute("href", ROUTES.section(COURSE.id, "exams"));
    expect(await within(exams).findByText("עוד אין")).toBeInTheDocument();
  });

  it("counts the mock exams that are ready", async () => {
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/mock-exams"), () => HttpResponse.json([MOCK_EXAM_SUMMARY])),
    );
    renderRoute(ROUTES.course(COURSE.id));
    const exams = await statCard("מבחנים לדוגמה");
    expect(await within(exams).findByText("1 מוכנים")).toBeInTheDocument();
  });

  it("links every course section from the tools hub", async () => {
    serveFrame();
    renderRoute(ROUTES.course(COURSE.id));
    const tools = await screen.findByRole("region", { name: "כלים" });
    const links = within(tools).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(
      COURSE_SECTIONS.map((section) => ROUTES.section(COURSE.id, section)),
    );
    expect(within(tools).getByRole("link", { name: "יש לי שאלה" })).toBeInTheDocument();
  });

  it("opens the course materials from the syllabus button", async () => {
    serveFrame();
    renderRoute(ROUTES.course(COURSE.id));
    expect(await screen.findByRole("link", { name: "סילבוס" })).toHaveAttribute(
      "href",
      ROUTES.section(COURSE.id, "materials"),
    );
  });

  it("lists the lectures in a table with a link to open each one", async () => {
    serveFrame({ lectures: [LECTURE] });
    renderRoute(ROUTES.course(COURSE.id));
    const section = await screen.findByRole("region", { name: "הרצאות" });
    const table = await within(section).findByRole("table");
    expect(within(table).getByRole("columnheader", { name: "נושא" })).toBeInTheDocument();
    const row = within(table).getByRole("row", { name: new RegExp(LECTURE.title) });
    expect(within(row).getByText("01")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "פתיחה" })).toHaveAttribute(
      "href",
      ROUTES.lecture(COURSE.id, LECTURE.id),
    );
    expect(within(section).getByRole("link", { name: "ייבוא מ-Zoom" })).toHaveAttribute(
      "href",
      ROUTES.zoomImport,
    );
  });

  it("says when the course has no lectures and offers to add one", async () => {
    serveFrame();
    renderRoute(ROUTES.course(COURSE.id));
    const section = await screen.findByRole("region", { name: "הרצאות" });
    expect(await within(section).findByText("עוד אין הרצאות בקורס.")).toBeInTheDocument();
    await userEvent.click(within(section).getByRole("button", { name: "הוספת הרצאה" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("keeps the course edit and delete actions behind the settings gear", async () => {
    serveFrame();
    renderRoute(ROUTES.course(COURSE.id));
    const gear = await screen.findByRole("button", { name: `פעולות לקורס ${COURSE.name}` });
    expect(screen.queryByRole("button", { name: "עריכה" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "מחיקה" })).not.toBeInTheDocument();
    await userEvent.click(gear);
    expect(await screen.findByRole("menuitem", { name: "עריכה" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "מחיקה" })).toBeInTheDocument();
  });
});
