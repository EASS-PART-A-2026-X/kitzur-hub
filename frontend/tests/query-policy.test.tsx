/**
 * Policies every data hook shares: whole lists, requests while the browser says it is offline,
 * one failure report per write, and refetching what a delete touched.
 */
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TASK_STATUS } from "../src/api/generated";
import { queryKeys } from "../src/api/keys";
import { createQueryClient } from "../src/app/queryClient";
import { LIST_PAGE_SIZE } from "../src/config/constants";
import { useCourseDeleteSummary } from "../src/hooks/useCourseDeleteSummary";
import { useCourses, useCreateCourse, useDeleteCourse } from "../src/hooks/useCourses";
import { useDeleteLecture, useLectures } from "../src/hooks/useLectures";
import { useDeleteMaterial, useMaterials, useUpdateMaterial } from "../src/hooks/useMaterials";
import { useDeleteTask, useTasks, useUpdateTask } from "../src/hooks/useTasks";
import { COURSE, LECTURE, MATERIAL, TASK } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

/** One row more than a page, so a single request always cuts the list. */
const ROWS = LIST_PAGE_SIZE + 1;

/**
 * Render a hook on a fresh query client.
 *
 * @param hook The hook call.
 * @returns The hook's result and its client.
 */
function renderQueryHook<T>(hook: () => T) {
  const client = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { ...renderHook(hook, { wrapper }), client };
}

/**
 * Serve a list one page at a time, as the backend does.
 *
 * @param path Backend path.
 * @param row The row every entry copies.
 */
function servePages(path: string, row: object) {
  const rows = Array.from({ length: ROWS }, (_, index) => ({ ...row, id: index + 1 }));
  server.use(
    http.get(apiUrl(path), ({ request }) => {
      const query = new URL(request.url).searchParams;
      const offset = Number(query.get("offset"));
      return HttpResponse.json(rows.slice(offset, offset + Number(query.get("limit"))));
    }),
  );
}

afterEach(() => {
  onlineManager.setOnline(true);
  window.sessionStorage.clear();
});

describe("Lists longer than one page", () => {
  const lists: { path: string; row: object; hook: () => { data?: unknown[] } }[] = [
    { path: "/courses", row: COURSE, hook: () => useCourses() },
    { path: "/courses/1/lectures", row: LECTURE, hook: () => useLectures(1) },
    { path: "/courses/1/materials", row: MATERIAL, hook: () => useMaterials(1) },
    { path: "/courses/1/tasks", row: TASK, hook: () => useTasks(1, null) },
  ];
  it.each(lists)("reads all of $path", async ({ path, row, hook }) => {
    servePages(path, row);
    const { result } = renderQueryHook(hook);
    await waitFor(() => expect(result.current.data).toHaveLength(ROWS));
  });

  it("counts every row in the delete summary", async () => {
    serveFrame();
    servePages("/courses/1/lectures", LECTURE);
    servePages("/courses/1/tasks", TASK);
    const { result } = renderQueryHook(() => useCourseDeleteSummary(1, true));
    await waitFor(() => expect(result.current.lectures).toBe(ROWS));
    await waitFor(() => expect(result.current.tasks).toBe(ROWS));
  });
});

describe("While the browser reports it is offline", () => {
  it("still reads and writes, because the server may be on this machine", async () => {
    onlineManager.setOnline(false);
    serveFrame();
    server.use(http.post(apiUrl("/courses"), () => HttpResponse.json(COURSE, { status: 201 })));
    const { result } = renderQueryHook(() => ({ list: useCourses(), create: useCreateCourse() }));
    await waitFor(() => expect(result.current.list.data).toEqual([COURSE]));
    act(() =>
      result.current.create.mutate({ name: "a", code: "b", semester: "c", exam_date: null }),
    );
    await waitFor(() => expect(result.current.create.isSuccess).toBe(true));
  });
});

describe("Quick consecutive writes", () => {
  it.each([
    {
      name: "task updates",
      path: "/tasks/:id",
      hook: (onError: () => void) => {
        const { mutate } = useUpdateTask(1, onError);
        return (taskId: number) => mutate({ taskId, changes: { status: TASK_STATUS.DONE } });
      },
    },
    {
      name: "task deletes",
      path: "/tasks/:id",
      hook: (onError: () => void) => useDeleteTask(1, onError).mutate,
    },
    {
      name: "material updates",
      path: "/materials/:id",
      hook: (onError: () => void) => {
        const { mutate } = useUpdateMaterial(1, onError);
        return (materialId: number) => mutate({ materialId, changes: { filename: "a.md" } });
      },
    },
    {
      name: "material deletes",
      path: "/materials/:id",
      hook: (onError: () => void) => useDeleteMaterial(1, onError).mutate,
    },
  ])("report every failure of $name", async ({ path, hook }) => {
    server.use(http.all(apiUrl(path), () => HttpResponse.json({ detail: "x" }, { status: 500 })));
    const onError = vi.fn();
    const { result } = renderQueryHook(() => hook(onError));
    act(() => {
      result.current(1);
      result.current(2);
    });
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(2));
  });
});

describe("Deleting", () => {
  it("a lecture refetches practice and tasks", async () => {
    server.use(http.delete(apiUrl("/lectures/5"), () => new HttpResponse(null, { status: 204 })));
    const { result, client } = renderQueryHook(() => useDeleteLecture({ id: 5, course_id: 1 }));
    const practice = queryKeys.practice.summary(1);
    const tasks = queryKeys.tasks.list(1, null);
    client.setQueryData(practice, {});
    client.setQueryData(tasks, []);
    await act(() => result.current.mutateAsync());
    expect(client.getQueryState(practice)?.isInvalidated).toBe(true);
    expect(client.getQueryState(tasks)?.isInvalidated).toBe(true);
  });

  it("a lecture forgets its unsent question, and the course page's loses its scope", async () => {
    server.use(http.delete(apiUrl("/lectures/5"), () => new HttpResponse(null, { status: 204 })));
    const { sessionStorage } = window;
    sessionStorage.setItem("kh.askDraft.1.5", JSON.stringify({ question: "א", lectureId: 5 }));
    sessionStorage.setItem("kh.askDraft.1.6", JSON.stringify({ question: "ב", lectureId: 6 }));
    sessionStorage.setItem("kh.askDraft.1", JSON.stringify({ question: "ג", lectureId: 5 }));
    const { result } = renderQueryHook(() => useDeleteLecture({ id: 5, course_id: 1 }));
    await act(() => result.current.mutateAsync());
    expect(sessionStorage.getItem("kh.askDraft.1.5")).toBeNull();
    expect(sessionStorage.getItem("kh.askDraft.1.6")).toContain('"lectureId":6');
    expect(sessionStorage.getItem("kh.askDraft.1")).toBe(JSON.stringify({ question: "ג" }));
    sessionStorage.clear();
  });

  it("a course forgets its unsent question", async () => {
    server.use(http.delete(apiUrl("/courses/1"), () => new HttpResponse(null, { status: 204 })));
    window.sessionStorage.setItem("kh.askDraft.1", "שאלה ישנה");
    const { result } = renderQueryHook(() => useDeleteCourse(1));
    await act(() => result.current.mutateAsync());
    expect(window.sessionStorage.getItem("kh.askDraft.1")).toBeNull();
  });
});

describe("A page that crashes while rendering", () => {
  it("says so in Hebrew and keeps the side column", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    serveFrame();
    server.use(http.get(apiUrl("/courses/1/tasks"), () => HttpResponse.json([null])));
    renderRoute("/courses/1/tasks");
    expect(
      await screen.findByRole("heading", { name: "משהו השתבש בדף" }, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "חזרה לדף הבית" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("navigation", { name: "הקורס" })).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("covers a crash of the frame itself", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    serveFrame();
    server.use(http.get(apiUrl("/courses"), () => HttpResponse.json([null])));
    renderRoute("/");
    expect(
      await screen.findByRole("heading", { name: "משהו השתבש בדף" }, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "רענון הדף" })).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});
