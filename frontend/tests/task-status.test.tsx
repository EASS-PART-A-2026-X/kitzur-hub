/**
 * Tasks page sections, and what starting, finishing or adding a task does to them, focus and status.
 */
import { cleanNotifications } from "@mantine/notifications";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Task, TaskStatus } from "../src/api/types";
import { DONE_TASKS_SHOWN } from "../src/config/tasks";
import { TASK } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const OLD: Task = { ...TASK, id: 1, title: "ישנה", status: "done", due_at: "2020-01-01T10:00:00" };
const LATE: Task = { ...TASK, id: 2, title: "באיחור", status: "doing" };
const NEXT: Task = { ...TASK, id: 3, title: "הבאה" };

let tasks: Task[] = [];

/** The button that marks a task done. */
const finish = (title: string) => screen.findByRole("button", { name: `סיימתי: ${title}` });

/** Titles in one section's list, in order. */
const titlesIn = (section: string) =>
  within(screen.getByRole("list", { name: section }))
    .getAllByRole("button", { name: /^פעולות: / })
    .map((button) => button.getAttribute("aria-label")?.split(": ")[1]);

/** The status the server holds for a task. */
const statusOf = (id: number) => tasks.find((task) => task.id === id)?.status;

beforeEach(() => {
  tasks = [OLD, LATE, NEXT];
  serveFrame();
  server.use(
    http.get(apiUrl("/courses/1/tasks"), () => HttpResponse.json(tasks)),
    http.patch(apiUrl("/tasks/:id"), async ({ request, params }) => {
      const { status } = (await request.json()) as { status: TaskStatus };
      tasks = tasks.map((task) => (task.id === Number(params.id) ? { ...task, status } : task));
      return HttpResponse.json(tasks.find((task) => task.id === Number(params.id)));
    }),
    http.post(apiUrl("/courses/1/tasks"), async ({ request }) => {
      const created = { ...TASK, ...((await request.json()) as Partial<Task>), id: 99 };
      tasks = [...tasks, created];
      return HttpResponse.json(created, { status: 201 });
    }),
  );
});

/** Toasts live outside the page, so one test's undo button would show in the next. */
afterEach(() => cleanNotifications());

describe("Tasks page", () => {
  it("shows what is to do, in progress and done as separate sections", async () => {
    renderRoute("/courses/1/tasks");
    await finish(LATE.title);
    const sections = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(sections).toEqual(["לביצוע1", "בתהליך1", "בוצע1"]);
    expect(titlesIn("לביצוע")).toEqual([NEXT.title]);
    expect(titlesIn("בתהליך")).toEqual([LATE.title]);
    expect(titlesIn("בוצע")).toEqual([OLD.title]);
  });

  it("keeps an empty section and says so", async () => {
    tasks = [NEXT];
    renderRoute("/courses/1/tasks");
    await finish(NEXT.title);
    expect(screen.getByText("עוד לא התחלתם משימה.")).toBeInTheDocument();
    expect(screen.getByText("כאן יופיעו המשימות שתסיימו.")).toBeInTheDocument();
  });

  it("starts a task from its card, and the menu takes it back", async () => {
    renderRoute("/courses/1/tasks");
    await userEvent.click(await screen.findByRole("button", { name: `התחלתי: ${NEXT.title}` }));
    await waitFor(() => expect(titlesIn("בתהליך")).toEqual([LATE.title, NEXT.title]));
    expect(screen.queryByRole("button", { name: `התחלתי: ${NEXT.title}` })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: `פעולות: ${NEXT.title}` }));
    await userEvent.click(await screen.findByRole("menuitem", { name: 'החזרה ל"לביצוע"' }));
    await waitFor(() => expect(titlesIn("לביצוע")).toEqual([NEXT.title]));
  });

  it("shows the latest finished tasks first and the rest on request", async () => {
    tasks = Array.from({ length: DONE_TASKS_SHOWN + 1 }, (_, i) => ({
      ...OLD,
      id: i + 1,
      title: `גמורה ${i + 1}`,
    }));
    renderRoute("/courses/1/tasks");
    const more = await screen.findByRole("button", { name: "הצגת כל 6 המשימות שבוצעו" });
    expect(titlesIn("בוצע")).toHaveLength(DONE_TASKS_SHOWN);
    expect(titlesIn("בוצע")[0]).toBe("גמורה 6");
    await userEvent.click(more);
    expect(titlesIn("בוצע")).toHaveLength(DONE_TASKS_SHOWN + 1);
  });

  it("shows a new task in its section", async () => {
    renderRoute("/courses/1/tasks");
    await finish(LATE.title);
    await userEvent.click(screen.getByRole("button", { name: "משימה חדשה" }));
    await userEvent.type(screen.getByLabelText(/כותרת/), "חדשה");
    await userEvent.click(screen.getByRole("button", { name: "יצירה" }));
    await finish("חדשה");
    expect(titlesIn("לביצוע")).toEqual([NEXT.title, "חדשה"]);
  });

  it("moves focus to the next task of the section, and undo restores the exact status", async () => {
    tasks = [OLD, LATE, { ...NEXT, status: "doing" }];
    renderRoute("/courses/1/tasks");
    (await finish(LATE.title)).focus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByText(/באיחור.* עברה ל"בוצע"/)).toBeInTheDocument();
    await waitFor(async () => expect(await finish(NEXT.title)).toHaveFocus());
    await userEvent.click(screen.getByRole("button", { name: "ביטול הפעולה" }));
    await waitFor(() => expect(statusOf(LATE.id)).toBe("doing"));
    await waitFor(async () => expect(await finish(LATE.title)).toHaveFocus());
  });

  it("moves focus to the heading when the last task leaves a section", async () => {
    renderRoute("/courses/1/tasks");
    (await finish(NEXT.title)).focus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByText("אין משימות שמחכות לכם.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
  });

  it("returns a task to in progress when it is reopened", async () => {
    renderRoute("/courses/1/tasks");
    await userEvent.click(await finish(LATE.title));
    await userEvent.click(await screen.findByRole("button", { name: `פתיחה מחדש: ${LATE.title}` }));
    await waitFor(() => expect(statusOf(LATE.id)).toBe("doing"));
  });
});
