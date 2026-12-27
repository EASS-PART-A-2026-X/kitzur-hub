/**
 * The add-to-calendar menu on task rows, against a mocked backend.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TASK_STATUS } from "../src/api/generated";
import type { Task } from "../src/api/types";
import { TASK } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

/**
 * Serve the course and its tasks.
 *
 * @param tasks The task list.
 */
function serveCourse(tasks: Task[]) {
  serveFrame();
  server.use(http.get(apiUrl("/courses/1/tasks"), () => HttpResponse.json(tasks)));
}

/** Object URL the stubbed `URL.createObjectURL` hands out. */
const BLOB_URL = "blob:task";

/**
 * Open the calendar menu of the fixture task.
 */
async function openMenu() {
  serveCourse([TASK]);
  renderRoute("/courses/1/tasks");
  await userEvent.click(await screen.findByRole("button", { name: `הוספה ליומן: ${TASK.title}` }));
}

describe("Task calendar menu", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("downloads an .ics file and releases its object URL", async () => {
    // jsdom has no object URLs, so stand in for them on a copy of URL.
    let blob: Blob | undefined;
    const revoke = vi.fn();
    class StubUrl extends URL {
      /** Record the blob and return a fixed URL. */
      static override createObjectURL(value: Blob) {
        blob = value;
        return BLOB_URL;
      }
      static override revokeObjectURL = revoke;
    }
    vi.stubGlobal("URL", StubUrl);
    let filename = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      filename = this.download;
    });
    await openMenu();
    await userEvent.click(await screen.findByRole("menuitem", { name: "הורדת קובץ יומן (ics)" }));
    expect(filename).toBe(`task-${TASK.id}.ics`);
    expect(await blob?.text()).toContain(`SUMMARY:${TASK.title}`);
    await waitFor(() => expect(revoke).toHaveBeenCalledWith(BLOB_URL));
  });

  it("links an open task with a deadline to Google Calendar", async () => {
    await openMenu();
    const link = await screen.findByRole("menuitem", { name: "Google Calendar" });
    const url = new URL(link.getAttribute("href") ?? "");
    expect(url.searchParams.get("dates")).toBe("20991109/20991110");
    expect(url.searchParams.get("text")).toBe(TASK.title);
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("menuitem", { name: "הורדת קובץ יומן (ics)" })).toBeInTheDocument();
  });

  it("shows no menu for a done task or a task without a deadline", async () => {
    const done: Task = { ...TASK, id: 11, title: "Done task", status: TASK_STATUS.DONE };
    const undated: Task = { ...TASK, id: 12, title: "Undated task", due_at: null };
    serveCourse([done, undated]);
    renderRoute("/courses/1/tasks");
    await userEvent.click(await screen.findByRole("button", { name: "משימות שבוצעו (1)" }));
    expect(screen.getByText(done.title)).toBeInTheDocument();
    expect(screen.getByText(undated.title)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /הוספה ליומן/ })).not.toBeInTheDocument();
  });
});
