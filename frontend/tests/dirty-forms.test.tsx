/**
 * Dirty-form close guards across task, course, lecture and upload dialogs, plus Hebrew date
 * display beside native date/datetime-local fields.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { ROUTES } from "../src/config/constants";
import { COURSE_ZOOM_IMPORT } from "../src/config/zoomHandoff";
import { COURSE, LECTURE, LECTURE_DETAIL, TASK } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

describe("Dirty-form close guard and Hebrew date fields", () => {
  it("guards filled TaskFormModal on Esc, outside click and X, while untouched and saved close at once", async () => {
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/tasks"), () => HttpResponse.json(TASK, { status: 201 })),
    );
    renderRoute("/courses/1/tasks");

    // Untouched closes immediately on Esc.
    await userEvent.click(await screen.findByRole("button", { name: "משימה חדשה" }));
    expect(await screen.findByRole("dialog", { name: "משימה חדשה" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Filled asks on Esc; keeping editing preserves the typed value.
    await userEvent.click(screen.getByRole("button", { name: "משימה חדשה" }));
    const dialog = await screen.findByRole("dialog", { name: "משימה חדשה" });
    await userEvent.type(within(dialog).getByLabelText(/כותרת/), "מטלת בית");
    await userEvent.keyboard("{Escape}");
    const discard = await screen.findByRole("dialog", { name: "לסגור בלי לשמור?" });
    await userEvent.click(within(discard).getByRole("button", { name: "המשך עריכה" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "לסגור בלי לשמור?" })).toBeNull(),
    );
    expect(within(dialog).getByLabelText(/כותרת/)).toHaveValue("מטלת בית");

    // Outside click asks too; keeping editing keeps the dialog open.
    const overlay = document.querySelector(".mantine-Modal-overlay");
    if (!overlay) throw new Error("missing modal overlay");
    await userEvent.click(overlay);
    const outsideDiscard = await screen.findByRole("dialog", { name: "לסגור בלי לשמור?" });
    await userEvent.click(within(outsideDiscard).getByRole("button", { name: "המשך עריכה" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "לסגור בלי לשמור?" })).toBeNull(),
    );

    // X button asks too; confirming discard closes both dialogs.
    const closeBtn = dialog.querySelector("header button");
    if (!closeBtn) throw new Error("missing modal close button");
    await userEvent.click(closeBtn);
    const secondDiscard = await screen.findByRole("dialog", { name: "לסגור בלי לשמור?" });
    await userEvent.click(within(secondDiscard).getByRole("button", { name: "סגירה בלי שמירה" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Saving closes at once without prompting.
    await userEvent.click(screen.getByRole("button", { name: "משימה חדשה" }));
    const saveDialog = await screen.findByRole("dialog", { name: "משימה חדשה" });
    await userEvent.type(within(saveDialog).getByLabelText(/כותרת/), "מטלה שמורה");
    await userEvent.click(within(saveDialog).getByRole("button", { name: "יצירה" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("dialog", { name: "לסגור בלי לשמור?" })).toBeNull();
  });

  it("guards filled CourseFormModal on Esc and shows Hebrew date beside the native input", async () => {
    serveFrame();
    renderRoute("/courses/1");
    await userEvent.click(
      await screen.findByRole("button", { name: `פעולות לקורס ${COURSE.name}` }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "עריכה" }));
    const dialog = await screen.findByRole("dialog", { name: "עריכת קורס" });

    // Empty exam date shows the Hebrew day/month/year hint.
    expect(within(dialog).getByText("יום/חודש/שנה")).toBeInTheDocument();

    // Untouched closes at once.
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Editing exam date shows Hebrew date beside the native input and makes the form dirty.
    await userEvent.click(screen.getByRole("button", { name: `פעולות לקורס ${COURSE.name}` }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "עריכה" }));
    const editDialog = await screen.findByRole("dialog", { name: "עריכת קורס" });
    await userEvent.type(within(editDialog).getByLabelText(/תאריך מבחן/), "2026-12-22");
    expect(within(editDialog).getByText("22 בדצמבר 2026")).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    const discard = await screen.findByRole("dialog", { name: "לסגור בלי לשמור?" });
    await userEvent.click(within(discard).getByRole("button", { name: "סגירה בלי שמירה" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("guards filled LectureFormModal and displays held_on in Hebrew format", async () => {
    serveFrame({ lectures: [LECTURE] });
    server.use(http.get(apiUrl("/lectures/5"), () => HttpResponse.json(LECTURE_DETAIL)));
    renderRoute(ROUTES.lecture(1, 5));

    await userEvent.click(await screen.findByRole("button", { name: /פעולות להרצאה/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "עריכה" }));
    const dialog = await screen.findByRole("dialog", { name: "עריכת הרצאה" });
    expect(within(dialog).getByText("26 באוקטובר 2026")).toBeInTheDocument();

    // Untouched closes immediately.
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Edited asks before discarding.
    await userEvent.click(screen.getByRole("button", { name: /פעולות להרצאה/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "עריכה" }));
    const editDialog = await screen.findByRole("dialog", { name: "עריכת הרצאה" });
    await userEvent.type(within(editDialog).getByLabelText(/כותרת/), " מעודכן");
    await userEvent.keyboard("{Escape}");
    const discard = await screen.findByRole("dialog", { name: "לסגור בלי לשמור?" });
    await userEvent.click(within(discard).getByRole("button", { name: "סגירה בלי שמירה" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("guards AddLectureModal when a link draft is typed and closes at once once submitted", async () => {
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/lectures/import-link"), () =>
        HttpResponse.json(LECTURE, { status: 201 }),
      ),
    );
    renderRoute(ROUTES.lectures(1));
    await userEvent.click((await screen.findAllByRole("button", { name: "הוספת הרצאה" }))[0]);
    await screen.findByRole("dialog", { name: "הוספת הרצאה" });

    // Untouched closes at once.
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Typing a link makes it dirty; Esc asks before discarding.
    await userEvent.click(screen.getAllByRole("button", { name: "הוספת הרצאה" })[0]);
    const secondDialog = await screen.findByRole("dialog", { name: "הוספת הרצאה" });
    await userEvent.type(
      within(secondDialog).getByLabelText("קישור לסרטון ב-YouTube"),
      "https://www.youtube.com/watch?v=abc",
    );
    await userEvent.keyboard("{Escape}");
    const discard = await screen.findByRole("dialog", { name: "לסגור בלי לשמור?" });
    await userEvent.click(within(discard).getByRole("button", { name: "המשך עריכה" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "לסגור בלי לשמור?" })).toBeNull(),
    );

    // Submitting clears the draft so closing afterwards happens at once.
    await userEvent.click(within(secondDialog).getByRole("button", { name: "הוספה" }));
    await within(secondDialog).findByRole("link", { name: "פתיחה" });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it.each([
    { link: "יש לכם הקלטה ב-Zoom? ייבוא בלי קובץ", target: COURSE_ZOOM_IMPORT.path(COURSE.id) },
    { link: "פתיחה", target: ROUTES.lecture(1, LECTURE.id) },
  ])("asks before the $link link drops a typed video link", async ({ link, target }) => {
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/lectures/import-link"), () =>
        HttpResponse.json(LECTURE, { status: 201 }),
      ),
      http.get(apiUrl(`/lectures/${LECTURE.id}`), () => HttpResponse.json(LECTURE_DETAIL)),
    );
    const { router } = renderRoute(ROUTES.lectures(1));
    await userEvent.click((await screen.findAllByRole("button", { name: "הוספת הרצאה" }))[0]);
    const dialog = await screen.findByRole("dialog", { name: "הוספת הרצאה" });
    const field = within(dialog).getByLabelText("קישור לסרטון ב-YouTube");
    await userEvent.type(field, "https://youtu.be/one{Enter}");
    await within(dialog).findByRole("link", { name: "פתיחה" });
    await userEvent.type(field, "https://youtu.be/two");

    // Keeping the text stays on the page.
    await userEvent.click(within(dialog).getByRole("link", { name: link }));
    const first = await screen.findByRole("dialog", { name: "לסגור בלי לשמור?" });
    expect(router.state.location.pathname).toBe(ROUTES.lectures(1));
    await userEvent.click(within(first).getByRole("button", { name: "המשך עריכה" }));
    await waitFor(() => expect(first).not.toBeInTheDocument());
    expect(field).toHaveValue("https://youtu.be/two");

    await userEvent.click(within(dialog).getByRole("link", { name: link }));
    const second = await screen.findByRole("dialog", { name: "לסגור בלי לשמור?" });
    await userEvent.click(within(second).getByRole("button", { name: "סגירה בלי שמירה" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(target));
  });

  it("closes without leaving when the discard follows a refused link", async () => {
    serveFrame();
    const { router } = renderRoute(ROUTES.lectures(1));
    await userEvent.click((await screen.findAllByRole("button", { name: "הוספת הרצאה" }))[0]);
    const dialog = await screen.findByRole("dialog", { name: "הוספת הרצאה" });
    await userEvent.type(within(dialog).getByLabelText("קישור לסרטון ב-YouTube"), "https://a.b");
    await userEvent.click(within(dialog).getByRole("link", { name: /ייבוא בלי קובץ/ }));
    const first = await screen.findByRole("dialog", { name: "לסגור בלי לשמור?" });
    await userEvent.click(within(first).getByRole("button", { name: "המשך עריכה" }));
    await waitFor(() => expect(first).not.toBeInTheDocument());
    await userEvent.keyboard("{Escape}");
    const second = await screen.findByRole("dialog", { name: "לסגור בלי לשמור?" });
    await userEvent.click(within(second).getByRole("button", { name: "סגירה בלי שמירה" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.pathname).toBe(ROUTES.lectures(1));
  });

  it("shows Hebrew date and time beside the native task due_at input", async () => {
    serveFrame();
    renderRoute("/courses/1/tasks");
    await userEvent.click(await screen.findByRole("button", { name: "משימה חדשה" }));
    const dialog = await screen.findByRole("dialog", { name: "משימה חדשה" });
    expect(within(dialog).getByText("יום/חודש/שנה · שעה")).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/מועד הגשה/), "2099-11-30T23:59");
    expect(within(dialog).getByText("30 בנובמבר 2099 בשעה 23:59")).toBeInTheDocument();
  });
});
