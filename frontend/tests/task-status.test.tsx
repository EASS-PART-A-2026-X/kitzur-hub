/**
 * Tasks page order, and what checking off or adding a task does to the list, focus and status.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import type { Task, TaskStatus } from "../src/api/types";
import { TASK } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const OLD: Task = { ...TASK, id: 1, title: "ישנה", status: "done", due_at: "2020-01-01T10:00:00" };
const LATE: Task = { ...TASK, id: 2, title: "באיחור", status: "doing" };
const NEXT: Task = { ...TASK, id: 3, title: "הבאה" };
const OPEN_LIST = "רשימת המשימות";

let tasks: Task[] = [];

/** The checkbox that marks a task done. */
const check = (title: string) => screen.findByRole("checkbox", { name: `סימון כבוצע: ${title}` });

/** The option of the status filter. */
const filterBy = (label: string) =>
  userEvent.click(within(screen.getByRole("radiogroup")).getByText(label));

/** Titles in the list of open tasks. */
const openTitles = () =>
  within(screen.getByRole("list", { name: OPEN_LIST }))
    .getAllByRole("checkbox")
    .map((box) => box.getAttribute("aria-label")?.split(": ")[1]);

/** The status the server holds for a task. */
const statusOf = (id: number) => tasks.find((task) => task.id === id)?.status;

beforeEach(() => {
  tasks = [OLD, LATE, NEXT];
  serveFrame();
  server.use(
    http.get(apiUrl("/courses/1/tasks"), ({ request }) => {
      const status = new URL(request.url).searchParams.get("status");
      return HttpResponse.json(tasks.filter((task) => !status || task.status === status));
    }),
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

describe("Tasks page", () => {
  it("lists open tasks and keeps finished ones in a closed group below", async () => {
    renderRoute("/courses/1/tasks");
    await check(LATE.title);
    expect(openTitles()).toEqual([LATE.title, NEXT.title]);
    expect(screen.queryByText(OLD.title)).toBeNull();
    const group = screen.getByRole("button", { name: "משימות שבוצעו (1)" });
    expect(group).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(group);
    expect(screen.getByText(OLD.title)).toBeInTheDocument();
  });

  it("shows a new task that the active filter would hide", async () => {
    renderRoute("/courses/1/tasks");
    await check(LATE.title);
    await filterBy("בוצע");
    await screen.findByText(OLD.title);
    await userEvent.click(screen.getByRole("button", { name: "משימה חדשה" }));
    await userEvent.type(screen.getByLabelText(/כותרת/), "חדשה");
    await userEvent.click(screen.getByRole("button", { name: "יצירה" }));
    expect(await check("חדשה")).toBeInTheDocument();
  });

  it("offers undo that restores the exact status, and moves focus to the next task", async () => {
    renderRoute("/courses/1/tasks");
    (await check(LATE.title)).focus();
    await userEvent.keyboard(" ");
    expect(await screen.findByText(/באיחור.* סומנה כ"בוצע"/)).toBeInTheDocument();
    await waitFor(async () => expect(await check(NEXT.title)).toHaveFocus());
    await userEvent.click(screen.getByRole("button", { name: "ביטול הפעולה" }));
    await waitFor(() => expect(statusOf(LATE.id)).toBe("doing"));
    await waitFor(async () => expect(await check(LATE.title)).toHaveFocus());
  });

  it("moves focus to the heading when the last task leaves a filtered list", async () => {
    renderRoute("/courses/1/tasks");
    await check(LATE.title);
    await filterBy("לביצוע");
    await waitFor(() => expect(screen.queryByText(LATE.title)).toBeNull());
    (await check(NEXT.title)).focus();
    await userEvent.keyboard(" ");
    expect(await screen.findByText(/אין משימות בסטטוס/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("returns a task to in progress when it is unchecked again", async () => {
    renderRoute("/courses/1/tasks");
    await userEvent.click(await check(LATE.title));
    await userEvent.click(await screen.findByRole("button", { name: "משימות שבוצעו (2)" }));
    await userEvent.click(screen.getByRole("checkbox", { name: `פתיחה מחדש: ${LATE.title}` }));
    await waitFor(() => expect(statusOf(LATE.id)).toBe("doing"));
  });
});
