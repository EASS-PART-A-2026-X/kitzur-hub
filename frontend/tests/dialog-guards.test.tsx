/**
 * Form and confirmation dialogs: a half-filled date blocks saving, and no dialog closes while its
 * save or delete is still running.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { ROUTES } from "../src/config/constants";
import { COURSE, LECTURE, MATERIAL, TASK } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const HALF_FILLED = "התאריך לא מלא. השלימו את כל החלקים או נקו את השדה.";
const DISCARD = "לסגור בלי לשמור?";

/**
 * Make a date input report the state a browser gives a half-filled one. jsdom has no segmented
 * date editor, so it never sets `badInput` itself.
 *
 * @param input The date input, already empty.
 * @param badInput Whether the input holds an unfinished date.
 */
function setBadInput(input: HTMLElement, badInput: boolean) {
  Object.defineProperty(input, "validity", { configurable: true, value: { badInput } });
}

/**
 * A reply the test holds back until it calls `send`.
 *
 * @returns The pending reply and its trigger.
 */
function heldReply() {
  let send: (response: Response) => void = () => {};
  const reply = new Promise<Response>((resolve) => {
    send = resolve;
  });
  return { reply, send: (response: Response) => send(response) };
}

/**
 * Try every way out of a dialog and check that it stays open without asking to discard.
 *
 * @param dialog The dialog whose request is running.
 */
async function expectLocked(dialog: HTMLElement) {
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "ביטול" })).toBeDisabled());
  expect(dialog.querySelector("header button")).toBeDisabled();
  await userEvent.keyboard("{Escape}");
  const overlay = document.querySelector(".mantine-Modal-overlay");
  if (!overlay) throw new Error("missing modal overlay");
  await userEvent.click(overlay);
  expect(dialog).toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: DISCARD })).toBeNull();
}

describe("Half-filled dates", () => {
  it("blocks a new task with a half-filled deadline until the date is complete", async () => {
    const posted: unknown[] = [];
    serveFrame();
    server.use(
      http.post(apiUrl("/courses/1/tasks"), async ({ request }) => {
        posted.push(await request.json());
        return HttpResponse.json(TASK, { status: 201 });
      }),
    );
    renderRoute("/courses/1/tasks");
    await userEvent.click(await screen.findByRole("button", { name: "משימה חדשה" }));
    const dialog = await screen.findByRole("dialog", { name: "משימה חדשה" });
    const due = within(dialog).getByLabelText(/מועד הגשה/);
    setBadInput(due, true);
    await userEvent.click(within(dialog).getByRole("button", { name: "יצירה" }));

    // Every problem shows at once: the date and the missing title.
    expect(await within(dialog).findByText(HALF_FILLED)).toBeInTheDocument();
    expect(within(dialog).getByText("שדה חובה.")).toBeInTheDocument();
    expect(due).toHaveAttribute("aria-invalid", "true");

    await userEvent.type(within(dialog).getByLabelText(/כותרת/), "EX2");
    await userEvent.click(within(dialog).getByRole("button", { name: "יצירה" }));
    expect(within(dialog).getByText(HALF_FILLED)).toBeInTheDocument();
    expect(posted).toEqual([]);

    setBadInput(due, false);
    await userEvent.type(due, "2099-11-30T23:59");
    expect(within(dialog).queryByText(HALF_FILLED)).toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: "יצירה" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ title: "EX2", due_at: "2099-11-30T23:59" });
  });

  it("keeps a lecture's date when half of it was blanked", async () => {
    let patches = 0;
    serveFrame({ lectures: [LECTURE] });
    server.use(
      http.patch(apiUrl(`/lectures/${LECTURE.id}`), () => {
        patches += 1;
        return HttpResponse.json(LECTURE);
      }),
    );
    renderRoute(ROUTES.lectures(1));
    await userEvent.click(await screen.findByRole("button", { name: /פעולות להרצאה/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "עריכה" }));
    const dialog = await screen.findByRole("dialog", { name: "עריכת הרצאה" });
    const date = dialog.querySelector<HTMLInputElement>('input[type="date"]');
    if (!date) throw new Error("no date input");
    await userEvent.clear(date);
    setBadInput(date, true);
    await userEvent.click(within(dialog).getByRole("button", { name: "שמירה" }));
    expect(await within(dialog).findByText(HALF_FILLED)).toBeInTheDocument();
    expect(patches).toBe(0);
  });
});

describe("Dialogs with a request running", () => {
  it("keeps a form open until its save ends", async () => {
    const { reply, send } = heldReply();
    serveFrame();
    server.use(http.post(apiUrl("/courses/1/tasks"), () => reply));
    renderRoute("/courses/1/tasks");
    await userEvent.click(await screen.findByRole("button", { name: "משימה חדשה" }));
    const dialog = await screen.findByRole("dialog", { name: "משימה חדשה" });
    await userEvent.type(within(dialog).getByLabelText(/כותרת/), "EX2");
    await userEvent.click(within(dialog).getByRole("button", { name: "יצירה" }));
    await expectLocked(dialog);
    send(HttpResponse.json(TASK, { status: 201 }));
    expect(await screen.findByText("המשימה נוספה.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps a delete confirmation open and reports the failure", async () => {
    const { reply, send } = heldReply();
    serveFrame({ lectures: [LECTURE] });
    server.use(http.delete(apiUrl(`/lectures/${LECTURE.id}`), () => reply));
    renderRoute(ROUTES.lectures(1));
    await userEvent.click(await screen.findByRole("button", { name: /פעולות להרצאה/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "מחיקה" }));
    const dialog = await screen.findByRole("dialog", { name: "מחיקת הרצאה" });
    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    await expectLocked(dialog);
    send(HttpResponse.json({}, { status: 500 }));
    expect(await screen.findByText(/משהו השתבש בשרת/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps the course delete dialog open until the delete ends", async () => {
    const { reply, send } = heldReply();
    serveFrame();
    server.use(http.delete(apiUrl("/courses/1"), () => reply));
    renderRoute(ROUTES.course(COURSE.id));
    await userEvent.click(
      await screen.findByRole("button", { name: `פעולות לקורס ${COURSE.name}` }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "מחיקה" }));
    const dialog = await screen.findByRole("dialog", { name: "מחיקת קורס" });
    await userEvent.type(within(dialog).getByRole("textbox"), `${COURSE.code}{Enter}`);
    await expectLocked(dialog);
    send(HttpResponse.json({}, { status: 500 }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("asks before dropping a changed past exam date", async () => {
    const exam = { ...MATERIAL, kind: "past_exam" as const, exam_year: 2025 };
    serveFrame();
    server.use(http.get(apiUrl("/courses/1/materials"), () => HttpResponse.json([exam])));
    renderRoute("/courses/1/materials");
    await userEvent.click(await screen.findByRole("button", { name: /עריכת המועד/ }));
    const dialog = await screen.findByRole("dialog");
    const year = within(dialog).getByDisplayValue("2025");
    await userEvent.clear(year);
    await userEvent.type(year, "2024");
    await userEvent.keyboard("{Escape}");
    expect(await screen.findByRole("dialog", { name: DISCARD })).toBeInTheDocument();
    expect(year).toHaveValue("2024");
  });

  it("keeps the past exam date dialog open until its save ends", async () => {
    const { reply, send } = heldReply();
    const exam = { ...MATERIAL, kind: "past_exam" as const };
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/materials"), () => HttpResponse.json([exam])),
      http.patch(apiUrl(`/materials/${exam.id}`), () => reply),
    );
    renderRoute("/courses/1/materials");
    await userEvent.click(await screen.findByRole("button", { name: /עריכת המועד/ }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "שמירה" }));
    await expectLocked(dialog);
    send(HttpResponse.json(exam));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
