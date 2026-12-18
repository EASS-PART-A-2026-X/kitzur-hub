/**
 * The lectures page: lecture cards, the empty state and adding lectures.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import type { Lecture } from "../src/api/types";
import { ROUTES } from "../src/config/constants";
import { LECTURE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const SEVEN: Lecture = { ...LECTURE, id: 7, title: "שיעור 7: תכנון דינמי", held_on: "2026-11-03" };
const EIGHT: Lecture = {
  ...LECTURE,
  id: 8,
  title: "Intro to React Hooks and Effects",
  held_on: null,
};

/** The list of lecture cards. */
const cardList = () => screen.findByRole("list", { name: "רשימת ההרצאות" });

/**
 * Open the add-lecture dialog from the lectures page header.
 *
 * @returns The dialog.
 */
async function openAddDialog() {
  // The header button; an empty course also shows the same action in its empty state.
  const [headerButton] = await screen.findAllByRole("button", { name: "הוספת הרצאה" });
  await userEvent.click(headerButton);
  return screen.findByRole("dialog");
}

/**
 * The file input inside the add-lecture dialog.
 *
 * @param dialog The open dialog.
 * @returns The input.
 */
function fileInput(dialog: HTMLElement): HTMLInputElement {
  const input = dialog.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("no file input in the dialog");
  return input;
}

describe("Lectures page", () => {
  it("shows each lecture as a numbered card that opens the lecture", async () => {
    serveFrame({ lectures: [SEVEN, EIGHT] });
    renderRoute(ROUTES.lectures(1));
    expect(await screen.findByRole("heading", { level: 1, name: "הרצאות" })).toBeInTheDocument();
    const cards = within(await cardList()).getAllByRole("link");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveAttribute("href", "/courses/1/lectures/7");
    expect(cards[0]).toHaveTextContent("01");
    expect(cards[0]).toHaveTextContent("03.11.2026");
    expect(cards[1]).toHaveTextContent("02");
    expect(cards[1]).toHaveTextContent("ללא תאריך");
  });

  it("sets dir on lecture titles", async () => {
    serveFrame({ lectures: [SEVEN, EIGHT] });
    renderRoute(ROUTES.lectures(1));
    const list = await cardList();
    expect(within(list).getByText(EIGHT.title)).toHaveAttribute("dir", "ltr");
    expect(within(list).getByText(SEVEN.title)).toHaveAttribute("dir", "rtl");
  });

  it("links to the Zoom import", async () => {
    serveFrame();
    renderRoute(ROUTES.lectures(1));
    await screen.findByRole("heading", { level: 1 });
    expect(
      within(screen.getByRole("main")).getByRole("link", { name: "ייבוא מ-Zoom" }),
    ).toHaveAttribute("href", ROUTES.zoomImport);
  });

  it("explains a course with no lectures yet and offers to add one", async () => {
    serveFrame();
    renderRoute(ROUTES.lectures(1));
    expect(await screen.findByText(/עוד אין הרצאות/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "הוספת הרצאה" })).toHaveLength(2);
  });

  it("imports a lecture and shows its card", async () => {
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
    renderRoute(ROUTES.lectures(1));
    await screen.findByText(/עוד אין הרצאות/);
    const dialog = await openAddDialog();
    await userEvent.upload(
      fileInput(dialog),
      new File(["**[00:00:01] מרצה:** שלום"], "lecture.transcript.md", { type: "text/plain" }),
    );
    expect(await within(dialog).findByText(/יובא/)).toHaveTextContent("3 קטעים");
    expect(within(dialog).getByRole("link", { name: "פתיחה" })).toHaveAttribute(
      "href",
      "/courses/1/lectures/5",
    );
    expect(sent).toBe("**[00:00:01] מרצה:** שלום");
    expect(await within(await cardList()).findByRole("link", { name: /HTTP/ })).toBeInTheDocument();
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
    renderRoute(ROUTES.lectures(1));
    const dialog = await openAddDialog();
    await userEvent.upload(fileInput(dialog), [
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
    renderRoute(ROUTES.lectures(1));
    const dialog = await openAddDialog();
    await userEvent.upload(
      fileInput(dialog),
      new File(["# just a heading"], "a.md", { type: "text/plain" }),
    );
    expect(await within(dialog).findByText(/לא הצלחנו לקרוא את התוכן/)).toBeInTheDocument();
  });
});
