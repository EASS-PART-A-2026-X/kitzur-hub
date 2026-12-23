/**
 * Safe course deletion: lists real counts from existing endpoints, names unavailable kinds in
 * words instead of numbers, requires typing the course code, and leaves other dialogs one click.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { ROUTES } from "../src/config/constants";
import { COURSE, LECTURE, MATERIAL, TASK } from "./fixtures";
import { MOCK_EXAM_SUMMARY } from "./mockExamFixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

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
