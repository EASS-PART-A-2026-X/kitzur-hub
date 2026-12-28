/**
 * Safe course deletion: lists real counts from existing endpoints, names unavailable kinds in
 * words instead of numbers, requires typing the course code, and leaves other dialogs one click.
 */
import { notifications } from "@mantine/notifications";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { ROUTES } from "../src/config/constants";
import { COURSE, LECTURE, MATERIAL, TASK } from "./fixtures";
import { MOCK_EXAM_SUMMARY } from "./mockExamFixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

/** Toasts live outside React, so they would show up in the next test. */
afterEach(() => notifications.clean());

/** Open the course delete dialog from the Desk settings gear. */
async function openCourseDelete() {
  await userEvent.click(await screen.findByRole("button", { name: `פעולות לקורס ${COURSE.name}` }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "מחיקה" }));
  return screen.findByRole("dialog", { name: "מחיקת קורס" });
}

describe("Safe course deletion", () => {
  it("lists real counts for every kind and enables delete only when the course code matches", async () => {
    let deleted = false;
    serveFrame({
      courses: [COURSE],
      lectures: [LECTURE],
      tasks: [TASK, { ...TASK, id: 11 }, { ...TASK, id: 12 }],
    });
    server.use(
      http.get(apiUrl("/courses/1/materials"), () =>
        HttpResponse.json([MATERIAL, { ...MATERIAL, id: 4 }]),
      ),
      http.get(apiUrl("/courses/1/practice/summary"), () =>
        HttpResponse.json({
          questions: 5,
          attempted_questions: 2,
          attempts: 3,
          correct_attempts: 2,
          accuracy: 0.67,
        }),
      ),
      http.get(apiUrl("/courses/1/mock-exams"), () => HttpResponse.json([MOCK_EXAM_SUMMARY])),
      http.delete(apiUrl("/courses/1"), () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderRoute(ROUTES.course(COURSE.id));
    const dialog = await openCourseDelete();

    const list = await within(dialog).findByRole("list", { name: "מה יימחק עם הקורס" });
    expect(await within(list).findByText("הרצאה אחת")).toBeInTheDocument();
    expect(await within(list).findByText("שני קבצי חומר")).toBeInTheDocument();
    expect(within(list).getByText("3 משימות")).toBeInTheDocument();
    expect(await within(list).findByText("5 שאלות תרגול")).toBeInTheDocument();
    expect(await within(list).findByText("מבחן לדוגמה אחד")).toBeInTheDocument();

    const deleteButton = within(dialog).getByRole("button", { name: "מחיקה" });
    expect(deleteButton).toBeDisabled();

    const input = within(dialog).getByLabelText(new RegExp(COURSE.code));
    await userEvent.type(input, "WRONG");
    expect(deleteButton).toBeDisabled();

    await userEvent.clear(input);
    await userEvent.type(input, COURSE.code);
    expect(deleteButton).toBeEnabled();

    await userEvent.click(deleteButton);
    await waitFor(() => expect(deleted).toBe(true));
  });

  it("lands on Home with a toast once the course is gone", async () => {
    let courses = [COURSE];
    serveFrame();
    server.use(
      http.get(apiUrl("/courses"), () => HttpResponse.json(courses)),
      http.delete(apiUrl("/courses/1"), () => {
        courses = [];
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderRoute(ROUTES.course(COURSE.id));
    const dialog = await openCourseDelete();
    await userEvent.type(
      within(dialog).getByLabelText(new RegExp(COURSE.code)),
      `${COURSE.code}{Enter}`,
    );
    expect(await screen.findByText("הקורס נמחק.")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe(ROUTES.home));
    // The URL changes before Home is drawn.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.queryByText(COURSE.name)).toBeNull());
  });

  it("sends one delete for a double submit, and stays on the course when it fails", async () => {
    let requests = 0;
    let fail = () => {};
    const held = new Promise<void>((resolve) => {
      fail = resolve;
    });
    serveFrame();
    server.use(
      http.delete(apiUrl("/courses/1"), async () => {
        requests += 1;
        await held;
        return HttpResponse.json({ detail: "boom" }, { status: 500 });
      }),
    );
    const { router } = renderRoute(ROUTES.course(COURSE.id));
    const dialog = await openCourseDelete();
    await userEvent.type(within(dialog).getByLabelText(new RegExp(COURSE.code)), COURSE.code);
    const form = dialog.querySelector("form");
    if (!form) throw new Error("no delete form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(requests).toBeGreaterThan(0));
    fireEvent.submit(form);
    fail();
    expect(await screen.findByText(/משהו השתבש בשרת/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(requests).toBe(1);
    expect(router.state.location.pathname).toBe(ROUTES.course(COURSE.id));
    expect(screen.getByRole("heading", { level: 1, name: COURSE.name })).toBeInTheDocument();
  });

  it("explains in Hebrew that a demo course cannot be deleted, and stays on it", async () => {
    serveFrame();
    server.use(
      http.delete(apiUrl("/courses/1"), () =>
        HttpResponse.json({ detail: "protected" }, { status: 403 }),
      ),
    );
    const { router } = renderRoute(ROUTES.course(COURSE.id));
    const dialog = await openCourseDelete();
    await userEvent.type(
      within(dialog).getByLabelText(new RegExp(COURSE.code)),
      `${COURSE.code}{Enter}`,
    );
    expect(await screen.findByText(/זה חלק מתוכן ההדגמה/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.pathname).toBe(ROUTES.course(COURSE.id));
  });

  it.each([
    { stored: "\u200fCS\u200e  101\u2069", typed: "CS 101" },
    { stored: "CS 101", typed: "\u202bCS   101\u202c " },
  ])("accepts the code as it looks on screen ($typed)", async ({ stored, typed }) => {
    serveFrame({ courses: [{ ...COURSE, code: stored }] });
    renderRoute(ROUTES.course(COURSE.id));
    const dialog = await openCourseDelete();
    const input = within(dialog).getByRole("textbox");
    const deleteButton = within(dialog).getByRole("button", { name: "מחיקה" });
    await userEvent.type(input, "cs 101");
    expect(deleteButton).toBeDisabled();
    fireEvent.change(input, { target: { value: typed } });
    expect(deleteButton).toBeEnabled();
  });

  it("never accepts an empty code, even for a course whose code shows nothing", async () => {
    serveFrame({ courses: [{ ...COURSE, code: "\u200f" }] });
    renderRoute(ROUTES.course(COURSE.id));
    const dialog = await openCourseDelete();
    const deleteButton = within(dialog).getByRole("button", { name: "מחיקה" });
    expect(deleteButton).toBeDisabled();
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: " \u200e " } });
    expect(deleteButton).toBeDisabled();
  });

  it("counts everything when a kind fills more than one page", async () => {
    const total = 230;
    /** One page of a list, cut the way the server cuts it. */
    const page = <T extends { id: number }>(request: Request, item: T) => {
      const params = new URL(request.url).searchParams;
      const offset = Number(params.get("offset") ?? 0);
      const limit = Number(params.get("limit") ?? 50);
      const rows = Array.from({ length: total }, (_, index) => ({ ...item, id: index + 1 }));
      return HttpResponse.json(rows.slice(offset, offset + limit));
    };
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/lectures"), ({ request }) => page(request, LECTURE)),
      http.get(apiUrl("/courses/1/tasks"), ({ request }) => page(request, TASK)),
      http.get(apiUrl("/courses/1/materials"), ({ request }) => page(request, MATERIAL)),
    );
    renderRoute(ROUTES.course(COURSE.id));
    const dialog = await openCourseDelete();
    const list = await within(dialog).findByRole("list", { name: "מה יימחק עם הקורס" });
    expect(await within(list).findByText("230 הרצאות")).toBeInTheDocument();
    expect(await within(list).findByText("230 משימות")).toBeInTheDocument();
    expect(await within(list).findByText("230 קבצי חומר")).toBeInTheDocument();
  });

  it("names any kind without a count in words instead of a number", async () => {
    serveFrame({ courses: [COURSE], lectures: [LECTURE], tasks: [] });
    server.use(
      http.get(apiUrl("/courses/1/materials"), () =>
        HttpResponse.json({ detail: "boom" }, { status: 500 }),
      ),
      http.get(apiUrl("/courses/1/practice/summary"), () =>
        HttpResponse.json({ detail: "boom" }, { status: 500 }),
      ),
      http.get(apiUrl("/courses/1/mock-exams"), () => HttpResponse.json([])),
    );

    renderRoute(ROUTES.course(COURSE.id));
    const dialog = await openCourseDelete();

    const list = await within(dialog).findByRole("list", { name: "מה יימחק עם הקורס" });
    expect(await within(list).findByText("הרצאה אחת")).toBeInTheDocument();
    expect(await within(list).findByText("חומרי הקורס")).toBeInTheDocument();
    expect(await within(list).findByText("שאלות תרגול")).toBeInTheDocument();
    // Kinds with a known count of 0 are omitted instead of showing "0".
    expect(within(list).queryByText(/מבחן|מבחנים/)).toBeNull();
    expect(within(list).queryByText(/משימה|משימות/)).toBeNull();
  });

  it("clears the typed course code when the dialog is closed and reopened", async () => {
    serveFrame({ courses: [COURSE] });
    renderRoute(ROUTES.course(COURSE.id));
    const dialog = await openCourseDelete();
    const input = within(dialog).getByLabelText(new RegExp(COURSE.code));
    await userEvent.type(input, COURSE.code);
    expect(within(dialog).getByRole("button", { name: "מחיקה" })).toBeEnabled();

    await userEvent.click(within(dialog).getByRole("button", { name: "ביטול" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const reopened = await openCourseDelete();
    expect(within(reopened).getByLabelText(new RegExp(COURSE.code))).toHaveValue("");
    expect(within(reopened).getByRole("button", { name: "מחיקה" })).toBeDisabled();
  });

  it("keeps other confirm dialogs one click without a code input", async () => {
    serveFrame({ courses: [COURSE] });
    server.use(http.get(apiUrl("/courses/1/materials"), () => HttpResponse.json([MATERIAL])));
    renderRoute(ROUTES.section(COURSE.id, "materials"));
    await userEvent.click(
      await screen.findByRole("button", { name: `מחיקה: ${MATERIAL.filename}` }),
    );
    const dialog = await screen.findByRole("dialog", { name: "מחיקת קובץ" });
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    expect(within(dialog).getByRole("button", { name: "מחיקה" })).toBeEnabled();
  });
});
