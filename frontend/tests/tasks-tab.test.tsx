/**
 * The course frame and its Tasks page, against a mocked backend.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import type { Task } from "../src/api/types";
import { TASK } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

/**
 * Serve the course and a mutable task list.
 *
 * @param tasks Initial tasks; tests mutate the array to simulate server changes.
 */
function serveCourse(tasks: Task[]) {
  serveFrame();
  server.use(http.get(apiUrl("/courses/1/tasks"), () => HttpResponse.json(tasks)));
}

describe("Course frame and Tasks page", () => {
  it("lists tasks with their weight", async () => {
    serveCourse([TASK]);
    renderRoute("/courses/1/tasks");
    expect(await screen.findByText(TASK.title)).toBeInTheDocument();
    const tasksLink = screen.getByRole("link", { name: "המשימות שלי" });
    expect(tasksLink).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("20% מהציון")).toBeInTheDocument();
  });

  it("shows an empty state with a next step", async () => {
    serveCourse([]);
    renderRoute("/courses/1/tasks");
    expect(await screen.findByText(/הוסיפו את ההגשה הקרובה/)).toBeInTheDocument();
  });

  it("offers only the toolbar button to add a task when the list is empty", async () => {
    serveCourse([]);
    renderRoute("/courses/1/tasks");
    expect(await screen.findByText(/הוסיפו את ההגשה הקרובה/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "משימה חדשה" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "הוספת משימה" })).not.toBeInTheDocument();
  });

  it("says when a status filter matches nothing and resets to all tasks", async () => {
    serveFrame();
    server.use(
      http.get(apiUrl("/courses/1/tasks"), ({ request }) => {
        const status = new URL(request.url).searchParams.get("status");
        return HttpResponse.json([TASK].filter((task) => !status || task.status === status));
      }),
    );
    renderRoute("/courses/1/tasks");
    expect(await screen.findByText(TASK.title)).toBeInTheDocument();
    const filters = screen.getByRole("radiogroup", { name: "סינון לפי סטטוס" });
    await userEvent.click(within(filters).getByText("בוצע"));
    expect(await screen.findByText('אין משימות בסטטוס "בוצע".')).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "הצגת כל המשימות" }));
    expect(await screen.findByText(TASK.title)).toBeInTheDocument();
  });

  it("shows not-found for a missing course and for a malformed id", async () => {
    server.use(
      http.get(apiUrl("/courses/9"), () =>
        HttpResponse.json({ detail: "Course 9 not found" }, { status: 404 }),
      ),
    );
    const missing = renderRoute("/courses/9");
    expect(await screen.findByText("העמוד לא נמצא")).toBeInTheDocument();
    missing.unmount();
    renderRoute("/courses/abc");
    expect(await screen.findByText("העמוד לא נמצא")).toBeInTheDocument();
  });

  it("changes a task's status inline", async () => {
    let patched: unknown = null;
    serveCourse([TASK]);
    server.use(
      http.patch(apiUrl(`/tasks/${TASK.id}`), async ({ request }) => {
        patched = await request.json();
        return HttpResponse.json({ ...TASK, status: "done" });
      }),
    );
    renderRoute("/courses/1/tasks");
    await userEvent.click(await screen.findByRole("combobox", { name: `סטטוס: ${TASK.title}` }));
    await userEvent.click(await screen.findByRole("option", { name: "בוצע" }));
    await waitFor(() => expect(patched).toEqual({ status: "done" }));
  });

  it("creates a task with a deadline", async () => {
    const tasks: Task[] = [];
    let posted: Record<string, unknown> = {};
    serveCourse(tasks);
    server.use(
      http.post(apiUrl("/courses/1/tasks"), async ({ request }) => {
        posted = (await request.json()) as Record<string, unknown>;
        tasks.push({ ...TASK, ...posted, id: 11 } as Task);
        return HttpResponse.json(tasks[0], { status: 201 });
      }),
    );
    renderRoute("/courses/1/tasks");
    await userEvent.click(await screen.findByRole("button", { name: "משימה חדשה" }));
    await userEvent.type(screen.getByLabelText(/כותרת/), "EX2");
    await userEvent.type(screen.getByLabelText(/מועד הגשה/), "2099-11-30T23:59");
    await userEvent.click(screen.getByRole("button", { name: "יצירה" }));
    expect(await screen.findByText("EX2")).toBeInTheDocument();
    expect(posted).toMatchObject({ title: "EX2", due_at: "2099-11-30T23:59", weight_pct: null });
  });

  it("deletes from the row menu after confirmation", async () => {
    const tasks = [TASK];
    serveCourse(tasks);
    server.use(
      http.delete(apiUrl(`/tasks/${TASK.id}`), () => {
        tasks.pop();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoute("/courses/1/tasks");
    // Delete is not a button on the row: it sits in the row's actions menu.
    expect(screen.queryByRole("button", { name: /מחיקה/ })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: `פעולות: ${TASK.title}` }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "מחיקה" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    expect(await screen.findByText(/הוסיפו את ההגשה הקרובה/)).toBeInTheDocument();
  });

  it("tells the user a lost reply may still have saved the task", async () => {
    serveCourse([]);
    server.use(http.post(apiUrl("/courses/1/tasks"), () => HttpResponse.error()));
    renderRoute("/courses/1/tasks");
    await userEvent.click(await screen.findByRole("button", { name: "משימה חדשה" }));
    await userEvent.type(screen.getByLabelText(/כותרת/), "EX2");
    await userEvent.click(screen.getByRole("button", { name: "יצירה" }));
    expect(await screen.findByText(/לא ברור אם השינוי נשמר/)).toBeInTheDocument();
  });

  it("shows the lecture hint, quote and deep link for lecture-extracted tasks", async () => {
    serveCourse([
      {
        ...TASK,
        id: 22,
        title: "תרגיל בית 3",
        origin: "lecture",
        lecture_id: 5,
        segment_index: 2,
        start_sec: 71,
        quote: "תרגיל בית 3 להגשה עד יום ראשון",
      },
    ]);
    renderRoute("/courses/1/tasks");
    expect(await screen.findByText("מההרצאה")).toBeInTheDocument();
    expect(screen.getByText("תרגיל בית 3 להגשה עד יום ראשון")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "מעבר לרגע שבו הוזכרה המשימה (1:11)" }),
    ).toHaveAttribute("href", "/courses/1/lectures/5?seg=2");
    expect(screen.getByRole("link", { name: "מעבר לרגע שבו הוזכרה המשימה (1:11)" })).toHaveClass(
      "kh-text-action",
      "kh-ts",
    );
  });

  it("reports a failed change and keeps its row busy while a later change succeeds", async () => {
    const other: Task = { ...TASK, id: 11, title: "EX2" };
    let failFirst: () => void = () => {};
    const firstReply = new Promise<Response>((resolve) => {
      failFirst = () => resolve(HttpResponse.json({}, { status: 500 }));
    });
    const tasks = [TASK, other];
    serveCourse(tasks);
    server.use(
      http.patch(apiUrl(`/tasks/${TASK.id}`), () => firstReply),
      http.patch(apiUrl("/tasks/11"), () => {
        tasks[1] = { ...other, status: "done" };
        return HttpResponse.json(tasks[1]);
      }),
    );
    renderRoute("/courses/1/tasks");
    const first = await screen.findByRole("checkbox", { name: `סימון כבוצע: ${TASK.title}` });
    await userEvent.click(first);
    await userEvent.click(screen.getByRole("checkbox", { name: "סימון כבוצע: EX2" }));
    await userEvent.click(await screen.findByRole("button", { name: "משימות שבוצעו (1)" }));
    expect(screen.getByRole("checkbox", { name: "פתיחה מחדש: EX2" })).toBeChecked();
    expect(first).toBeDisabled();
    failFirst();
    expect(await screen.findByText(/משהו השתבש בשרת/)).toBeInTheDocument();
    await waitFor(() => expect(first).toBeEnabled());
  });

  it("marks a task done and reopens it in one click through the row checkbox", async () => {
    const patches: unknown[] = [];
    const tasks: Task[] = [TASK];
    serveCourse(tasks);
    server.use(
      http.patch(apiUrl(`/tasks/${TASK.id}`), async ({ request }) => {
        const body = (await request.json()) as { status: Task["status"] };
        patches.push(body);
        tasks[0] = { ...tasks[0], status: body.status };
        return HttpResponse.json(tasks[0]);
      }),
    );
    renderRoute("/courses/1/tasks");
    const markDone = await screen.findByRole("checkbox", {
      name: `סימון כבוצע: ${TASK.title}`,
    });
    expect(markDone).not.toBeChecked();
    await userEvent.click(markDone);
    await waitFor(() => expect(patches).toEqual([{ status: "done" }]));
    await userEvent.click(await screen.findByRole("button", { name: "משימות שבוצעו (1)" }));

    const markOpen = await screen.findByRole("checkbox", {
      name: `פתיחה מחדש: ${TASK.title}`,
    });
    expect(markOpen).toBeChecked();
    await userEvent.click(markOpen);
    await waitFor(() => expect(patches).toEqual([{ status: "done" }, { status: "todo" }]));
  });
});
