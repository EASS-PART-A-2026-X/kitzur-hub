/**
 * The lecture page inside the course frame: the settings gear, the transcript and deep links.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { STORAGE_KEYS } from "../src/config/storage";
import { LECTURE, LECTURE_DETAIL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const PAGE = "/courses/1/lectures/5";

/**
 * Open the lecture's settings gear menu.
 */
async function openGear() {
  await userEvent.click(await screen.findByRole("button", { name: /פעולות להרצאה/ }));
}

/**
 * Open the full transcript from the settings gear, as a student would.
 *
 * @returns The transcript list.
 */
async function openTranscript() {
  await openGear();
  await userEvent.click(await screen.findByRole("menuitem", { name: "צפייה בתמלול המלא" }));
  return screen.findByRole("list", { name: "תמלול" });
}

describe("Lecture page", () => {
  /** Serve the course frame and the lecture detail. */
  const serveDetail = () => {
    serveFrame({ lectures: [LECTURE] });
    server.use(http.get(apiUrl("/lectures/5"), () => HttpResponse.json(LECTURE_DETAIL)));
  };

  it("shows the transcript as timed rows, naming only voices other than the lecturer", async () => {
    serveDetail();
    renderRoute(PAGE);
    const transcript = await openTranscript();
    const rows = within(transcript).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("0:00");
    expect(within(transcript).queryByText("מרצה")).not.toBeInTheDocument();
    expect(within(rows[1]).getByText("סטודנט/ית")).toBeInTheDocument();
  });

  it("labels a student segment", async () => {
    serveDetail();
    renderRoute(PAGE);
    const transcript = await openTranscript();
    const rows = within(transcript).getAllByRole("listitem");
    expect(within(rows[1]).getByText("סטודנט/ית")).toBeInTheDocument();
  });

  it("remembers the lecture as opened once it loads", async () => {
    serveDetail();
    renderRoute(PAGE);
    await screen.findByRole("heading", { level: 1, name: LECTURE.title });
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.openedLectures) ?? "[]")).toEqual([5]),
    );
  });

  it("filters the transcript by search and counts the matches", async () => {
    serveDetail();
    renderRoute(PAGE);
    await openTranscript();
    const search = await screen.findByRole("textbox", { name: "חיפוש בתמלול" });
    await userEvent.type(search, "patch");
    expect(await screen.findByText("נמצאו שני קטעים")).toBeInTheDocument();
    expect(screen.queryByText("היום נדבר על HTTP ועל קודי סטטוס.")).not.toBeInTheDocument();
    await userEvent.clear(search);
    await userEvent.type(search, "xyz");
    expect(await screen.findByText("לא נמצאו קטעים תואמים")).toBeInTheDocument();
  });

  it("starts the next lecture fresh, even when it is already cached", async () => {
    const second = { ...LECTURE_DETAIL, id: 6, title: "הרצאה שנייה" };
    serveFrame({ lectures: [LECTURE, second] });
    server.use(
      http.get(apiUrl("/lectures/5"), () => HttpResponse.json(LECTURE_DETAIL)),
      http.get(apiUrl("/lectures/6"), () => HttpResponse.json(second)),
    );
    renderRoute("/courses/1/lectures/6");
    await screen.findByRole("heading", { level: 1, name: "הרצאה שנייה" });
    const nav = await screen.findByRole("navigation", { name: "הקורס" });
    await userEvent.click(within(nav).getByRole("link", { name: "הרצאות" }));
    await userEvent.click(await screen.findByRole("link", { name: /שיעור 2/ }));
    await screen.findByRole("heading", { level: 1, name: LECTURE.title });
    await openTranscript();
    await userEvent.type(await screen.findByRole("textbox", { name: "חיפוש בתמלול" }), "xyz");
    expect(await screen.findByText("לא נמצאו קטעים תואמים")).toBeInTheDocument();

    await userEvent.click(within(nav).getByRole("link", { name: "הרצאות" }));
    await userEvent.click(await screen.findByRole("link", { name: /הרצאה שנייה/ }));
    await screen.findByRole("heading", { level: 1, name: "הרצאה שנייה" });
    expect(screen.queryByRole("list", { name: "תמלול" })).toBeNull();
    const transcript = await openTranscript();
    expect(screen.getByRole("textbox", { name: "חיפוש בתמלול" })).toHaveValue("");
    expect(within(transcript).getAllByRole("listitem")).toHaveLength(3);
  });

  it("renames the lecture", async () => {
    let patched: unknown = null;
    serveDetail();
    server.use(
      http.patch(apiUrl("/lectures/5"), async ({ request }) => {
        patched = await request.json();
        return HttpResponse.json({ ...LECTURE, title: "חדש" });
      }),
    );
    renderRoute(PAGE);
    await openGear();
    await userEvent.click(await screen.findByRole("menuitem", { name: "עריכה" }));
    const title = screen.getByLabelText(/כותרת/);
    await userEvent.clear(title);
    await userEvent.type(title, "חדש");
    await userEvent.click(screen.getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(patched).toEqual({ title: "חדש", held_on: "2026-10-26" }));
  });

  it("deletes after confirmation and opens the lecture list", async () => {
    serveDetail();
    server.use(http.delete(apiUrl("/lectures/5"), () => new HttpResponse(null, { status: 204 })));
    const { router } = renderRoute(PAGE);
    await openGear();
    await userEvent.click(await screen.findByRole("menuitem", { name: "מחיקה" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/courses/1/lectures"));
  });

  it("treats a lecture from another course as not found", async () => {
    serveFrame({ lectures: [LECTURE] });
    server.use(
      http.get(apiUrl("/lectures/7"), () =>
        HttpResponse.json({ ...LECTURE_DETAIL, id: 7, course_id: 2 }),
      ),
    );
    renderRoute("/courses/1/lectures/7");
    expect(await screen.findByText("העמוד לא נמצא")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "תמלול" })).not.toBeInTheDocument();
  });

  it("asks before deleting with a readable, non-filled confirm action", async () => {
    serveDetail();
    renderRoute(PAGE);
    await openGear();
    await userEvent.click(await screen.findByRole("menuitem", { name: "מחיקה" }));
    const dialog = await screen.findByRole("dialog");
    const buttons = within(dialog).getAllByRole("button", { name: /ביטול|מחיקה/ });
    const confirm = within(dialog).getByRole("button", { name: "מחיקה" });
    expect(buttons.at(-1)).toBe(confirm);
    expect(confirm).not.toHaveAttribute("data-variant", "filled");
    expect(confirm).toHaveClass("kh-danger-action");
  });

  it("asks about this lecture only, from its ask mode box", async () => {
    serveDetail();
    renderRoute(PAGE);
    await userEvent.click(await screen.findByRole("tab", { name: /^יש לי שאלה/ }));
    expect(await screen.findByRole("button", { name: "שליחה" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "איפה לחפש" })).toBeNull();
  });

  it("opens a deep link past the first page and highlights the block", async () => {
    const segments = Array.from({ length: 260 }, (_, i) => ({
      start_sec: i * 10,
      end_sec: i * 10 + 9,
      speaker: "lecturer" as const,
      text: `קטע מספר ${i}`,
    }));
    serveFrame({ lectures: [LECTURE] });
    server.use(
      http.get(apiUrl("/lectures/5"), () => HttpResponse.json({ ...LECTURE_DETAIL, segments })),
    );
    renderRoute(`${PAGE}?seg=215`);
    const block = await screen.findByText("קטע מספר 215");
    expect(block.closest("[data-highlighted]")).toHaveAttribute("data-highlighted", "true");
    expect(document.querySelectorAll("[data-highlighted]")).toHaveLength(1);
  });

  it("scrolls to a far block when the open transcript has not rendered it yet", async () => {
    const segments = Array.from({ length: 600 }, (_, i) => ({
      start_sec: i,
      end_sec: i + 1,
      speaker: "lecturer" as const,
      text: `קטע מספר ${i}`,
    }));
    const scrolled: (string | null)[] = [];
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (
      this: Element,
    ) {
      scrolled.push(this.textContent);
    });
    serveFrame({ lectures: [LECTURE] });
    server.use(
      http.get(apiUrl("/lectures/5"), () => HttpResponse.json({ ...LECTURE_DETAIL, segments })),
    );
    const { router } = renderRoute(`${PAGE}?seg=0`);
    await screen.findByText("קטע מספר 0");
    scrolled.length = 0;
    await act(() => router.navigate(`${PAGE}?seg=450`));
    expect(scrolled).toEqual([expect.stringContaining("קטע מספר 450")]);

    await userEvent.click(screen.getByRole("button", { name: /^הצגת עוד/ }));
    expect(scrolled).toHaveLength(1);
    scroll.mockRestore();
  });

  it("falls back to the block at a time given in seconds", async () => {
    serveDetail();
    renderRoute(`${PAGE}?t=65`);
    const block = await screen.findByText("מה ההבדל בין PATCH ל-PUT?");
    expect(block.closest("[data-highlighted]")).toHaveAttribute("data-highlighted", "true");
  });

  it("treats a malformed id as not found", async () => {
    serveFrame();
    renderRoute("/courses/1/lectures/abc");
    expect(await screen.findByText("העמוד לא נמצא")).toBeInTheDocument();
  });
});
