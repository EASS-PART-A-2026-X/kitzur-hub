/**
 * The lectures page: lecture cards, the empty state and adding lectures.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import type { Lecture } from "../src/api/types";
import { ROUTES } from "../src/config/constants";
import { COURSE_ZOOM_IMPORT } from "../src/config/zoomHandoff";
import { COURSE, LECTURE } from "./fixtures";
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

/**
 * Open the settings menu on a lecture card.
 *
 * @param title The lecture's title.
 */
async function openSettings(title: string) {
  await userEvent.click(await screen.findByRole("button", { name: `פעולות להרצאה ${title}` }));
  await screen.findByRole("menu");
}

describe("Lectures page", () => {
  it("shows each lecture as a numbered card that opens the lecture", async () => {
    serveFrame({ lectures: [SEVEN, EIGHT] });
    renderRoute(ROUTES.lectures(1));
    expect(await screen.findByRole("heading", { level: 1, name: "הרצאות" })).toBeInTheDocument();
    const cards = within(await cardList()).getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByRole("link")).toHaveAttribute("href", "/courses/1/lectures/7");
    expect(cards[0]).toHaveTextContent("01");
    expect(cards[0]).toHaveTextContent("03.11.2026");
    expect(cards[1]).toHaveTextContent("02");
    expect(cards[1]).toHaveTextContent("ללא תאריך");
  });

  it("shows plain analyzed text on each lecture card", async () => {
    serveFrame({
      lectures: [
        { ...SEVEN, analyzed: true },
        { ...EIGHT, analyzed: false },
      ],
    });
    renderRoute(ROUTES.lectures(1));
    const cards = within(await cardList()).getAllByRole("listitem");
    expect(within(cards[0]).getByText("סוכמה")).toBeInTheDocument();
    expect(within(cards[1]).getByText("טרם סוכמה")).toBeInTheDocument();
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
    await screen.findByRole("navigation", { name: "נתיב ניווט" });
    expect(
      within(screen.getByRole("main")).getByRole("link", { name: "ייבוא מ-Zoom" }),
    ).toHaveAttribute("href", COURSE_ZOOM_IMPORT.path(COURSE.id));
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
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(fileInput(dialog), [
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

  it("opens edit and delete from the card's settings gear without leaving the page", async () => {
    serveFrame({ lectures: [SEVEN] });
    renderRoute(ROUTES.lectures(1));
    await openSettings(SEVEN.title);
    expect(screen.getByRole("menuitem", { name: "עריכה" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "מחיקה" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "הרצאות" })).toBeInTheDocument();
  });

  it("edits a lecture from its card", async () => {
    let sent: unknown = null;
    serveFrame({ lectures: [SEVEN] });
    server.use(
      http.patch(apiUrl("/lectures/7"), async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ ...SEVEN, title: "שיעור 7" });
      }),
    );
    renderRoute(ROUTES.lectures(1));
    await openSettings(SEVEN.title);
    await userEvent.click(screen.getByRole("menuitem", { name: "עריכה" }));
    const dialog = await screen.findByRole("dialog", { name: "עריכת הרצאה" });
    const title = within(dialog).getByRole("textbox", { name: /כותרת/ });
    expect(title).toHaveValue(SEVEN.title);
    await userEvent.clear(title);
    await userEvent.type(title, "שיעור 7");
    await userEvent.click(within(dialog).getByRole("button", { name: "שמירה" }));
    expect(await screen.findByText("ההרצאה נשמרה.")).toBeInTheDocument();
    expect(sent).toEqual({ title: "שיעור 7", held_on: SEVEN.held_on });
  });

  it("deletes a lecture from its card after confirming", async () => {
    let lectures: Lecture[] = [SEVEN, EIGHT];
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/lectures"), () => HttpResponse.json(lectures)),
      http.delete(apiUrl("/lectures/7"), () => {
        lectures = [EIGHT];
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoute(ROUTES.lectures(1));
    await openSettings(SEVEN.title);
    await userEvent.click(screen.getByRole("menuitem", { name: "מחיקה" }));
    const dialog = await screen.findByRole("dialog", { name: "מחיקת הרצאה" });
    expect(dialog).toHaveTextContent(SEVEN.title);
    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    expect(await screen.findByText("ההרצאה נמחקה.")).toBeInTheDocument();
    const list = await cardList();
    await expect.poll(() => within(list).queryByText(SEVEN.title)).toBeNull();
    expect(within(list).getByText(EIGHT.title)).toBeInTheDocument();
  });
});
