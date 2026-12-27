/**
 * Leaving a page with unsaved input asks first: browser Back, the side menu and a reload.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { ROUTES } from "../src/config/constants";
import { COURSE_ZOOM_IMPORT } from "../src/config/zoomHandoff";
import he from "../src/i18n/locales/he";
import { COURSE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const DISCARD = "לסגור בלי לשמור?";

/**
 * Go from the tasks page to Home and open the new course form there.
 *
 * @returns The router and the open dialog.
 */
async function openNewCourse() {
  serveFrame();
  const { router } = renderRoute("/courses/1/tasks");
  await screen.findByRole("button", { name: "משימה חדשה" });
  await act(() => router.navigate(ROUTES.home));
  const [button] = await screen.findAllByRole("button", { name: "קורס חדש" });
  await userEvent.click(button);
  return { router, dialog: await screen.findByRole("dialog", { name: "קורס חדש" }) };
}

/**
 * Fire the browser's unload event.
 *
 * @returns True when something on the page holds the unload back.
 */
function unloadIsHeld(): boolean {
  return !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
}

describe("leaving with unsaved input", () => {
  it("asks on Back, keeps the text on 'keep editing' and leaves once on discard", async () => {
    const { router, dialog } = await openNewCourse();
    await userEvent.type(within(dialog).getByLabelText(/שם הקורס/), "רשתות");

    await act(() => router.navigate(-1));
    const question = await screen.findByRole("dialog", { name: DISCARD });
    expect(router.state.location.pathname).toBe(ROUTES.home);
    await userEvent.click(within(question).getByRole("button", { name: "המשך עריכה" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: DISCARD })).toBeNull());
    expect(within(dialog).getByLabelText(/שם הקורס/)).toHaveValue("רשתות");

    await act(() => router.navigate(-1));
    const again = await screen.findByRole("dialog", { name: DISCARD });
    await userEvent.click(within(again).getByRole("button", { name: "סגירה בלי שמירה" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/courses/1/tasks"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not ask on Back when nothing was typed", async () => {
    const { router } = await openNewCourse();
    expect(unloadIsHeld()).toBe(false);
    await act(() => router.navigate(-1));
    await waitFor(() => expect(router.state.location.pathname).toBe("/courses/1/tasks"));
    expect(screen.queryByRole("dialog", { name: DISCARD })).toBeNull();
  });

  it("opens the new course after a save without asking", async () => {
    const { router, dialog } = await openNewCourse();
    server.use(http.post(apiUrl("/courses"), () => HttpResponse.json(COURSE, { status: 201 })));
    await userEvent.type(within(dialog).getByLabelText(/שם הקורס/), COURSE.name);
    await userEvent.type(within(dialog).getByLabelText(/קוד/), COURSE.code);
    await userEvent.type(within(dialog).getByLabelText(/סמסטר/), COURSE.semester);
    expect(unloadIsHeld()).toBe(true);
    await userEvent.click(within(dialog).getByRole("button", { name: "יצירה" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(ROUTES.course(COURSE.id)));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(unloadIsHeld()).toBe(false);
  });

  it("leaves the add-lecture dialog through its own link with one question", async () => {
    serveFrame();
    const { router } = renderRoute("/courses/1/lectures");
    const [button] = await screen.findAllByRole("button", { name: "הוספת הרצאה" });
    await userEvent.click(button);
    const dialog = await screen.findByRole("dialog", { name: "הוספת הרצאה" });
    await userEvent.type(within(dialog).getByRole("textbox"), "https://youtu.be/x");
    await userEvent.click(within(dialog).getByRole("link", { name: he.lectures.fromZoom }));
    const question = await screen.findByRole("dialog", { name: DISCARD });
    await userEvent.click(within(question).getByRole("button", { name: "סגירה בלי שמירה" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(COURSE_ZOOM_IMPORT.path(1)));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
