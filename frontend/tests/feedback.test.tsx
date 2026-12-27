/**
 * What the student sees after something failed: one toast at a time, a lost answer, a missing page.
 */
import { notifications } from "@mantine/notifications";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, HttpResponse, http } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import type { Task } from "../src/api/types";
import he from "../src/i18n/locales/he";
import { TASK } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

/** Long enough to look at the dialog while it saves. */
const SAVE_MS = 100;
const OTHER: Task = { ...TASK, id: 11, title: "EX2" };

afterEach(() => notifications.clean());

/**
 * Open the tasks page over a given list, with the new task dialog on it.
 *
 * @param tasks The list to serve; a test may change it later.
 * @returns The dialog, with a title typed.
 */
async function openNewTask(tasks: Task[]) {
  serveFrame();
  server.use(http.get(apiUrl("/courses/1/tasks"), () => HttpResponse.json(tasks)));
  renderRoute("/courses/1/tasks");
  await userEvent.click(await screen.findByRole("button", { name: "משימה חדשה" }));
  const dialog = await screen.findByRole("dialog");
  await userEvent.type(within(dialog).getByLabelText(/כותרת/), "EX3");
  return dialog;
}

describe("error toasts", () => {
  it("shows one error at a time, headed by the task that failed", async () => {
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/tasks"), () => HttpResponse.json([TASK, OTHER])),
      http.patch(apiUrl("/tasks/:id"), () => HttpResponse.json({}, { status: 500 })),
    );
    renderRoute("/courses/1/tasks");
    for (const { title } of [TASK, OTHER]) {
      await userEvent.click(await screen.findByRole("checkbox", { name: `סימון כבוצע: ${title}` }));
      await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(title));
    }
    expect(screen.getAllByText(he.errors.server)).toHaveLength(1);
    expect(screen.getByRole("alert")).not.toHaveTextContent(TASK.title);
  });
});

describe("a save whose answer was lost", () => {
  it("keeps the form and its text, and checks without a page refresh", async () => {
    const tasks = [TASK];
    const dialog = await openNewTask(tasks);
    server.use(http.post(apiUrl("/courses/1/tasks"), () => HttpResponse.error()));
    await userEvent.click(within(dialog).getByRole("button", { name: "יצירה" }));
    expect(await within(dialog).findByText(he.errors.outcome.inForm)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/כותרת/)).toHaveValue("EX3");
    expect(within(dialog).getByRole("button", { name: he.common.retry })).toBeEnabled();

    tasks.push({ ...TASK, id: 12, title: "EX3" });
    await userEvent.click(within(dialog).getByRole("button", { name: he.errors.outcome.check }));
    expect(await within(dialog).findByText(he.errors.outcome.freshInForm)).toBeInTheDocument();
    expect(screen.getByText("EX3")).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/כותרת/)).toHaveValue("EX3");
  });
});

describe("focus after a failed save", () => {
  it("returns to the save button and Tab stays in the dialog", async () => {
    const dialog = await openNewTask([]);
    server.use(
      http.post(apiUrl("/courses/1/tasks"), async () => {
        await delay(SAVE_MS);
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    const save = within(dialog).getByRole("button", { name: "יצירה" });
    save.focus();
    await userEvent.keyboard("{Enter}");
    // jsdom leaves focus on a disabled button, a browser drops it: so check where it waits.
    await waitFor(() => expect(dialog).toHaveFocus());
    await screen.findByText(he.errors.server);
    await waitFor(() => expect(save).toHaveFocus());
    for (let step = 0; step < 7; step += 1) {
      await userEvent.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
  });
});

describe("a deleted item's page", () => {
  it.each([
    { path: "/courses/1/lectures/999", label: "לכל ההרצאות", to: "lectures" },
    {
      path: "/courses/1/exams/7/attempts/999",

      label: "לכל המבחנים",
      to: "exams",
    },
  ])("links $path to its list instead of a retry", async ({ path, label, to }) => {
    serveFrame();
    server.use(
      http.get(/\/(lectures|attempts|mock-exam-attempts|mock-exams)\/(999|7)/, () =>
        HttpResponse.json({ detail: "gone" }, { status: 404 }),
      ),
    );
    renderRoute(path);
    const link = await screen.findByRole("link", { name: label });
    expect(link).toHaveAttribute("href", `/courses/1/${to}`);
    expect(screen.queryByRole("button", { name: he.common.retry })).toBeNull();
  });
});
