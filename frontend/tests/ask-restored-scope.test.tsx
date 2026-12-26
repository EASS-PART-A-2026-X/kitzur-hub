/**
 * The scope of an Ask question: a restored one outlives the send, a lecture that is gone is no
 * scope, and a new link wins over an earlier pick. A blocked storage leaves no stale draft.
 */
import { act, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ROUTES } from "../src/config/constants";
import { useAskComposer } from "../src/hooks/useAskComposer";
import { clearAskDraft, clearSentAskDraft } from "../src/hooks/useAskDraft";
import { COURSE, LECTURE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const COURSE_ID = 1;
const QUESTION = "שאלה";

/**
 * Open the course page's composer with a question already saved for a lecture.
 *
 * @param lectureId The saved scope.
 * @returns The rendered hook.
 */
function restore(lectureId: number) {
  const saved = JSON.stringify({ question: QUESTION, lectureId });
  window.sessionStorage.setItem(`kh.askDraft.${COURSE_ID}`, saved);
  return renderHook(() =>
    useAskComposer({ courseId: COURSE_ID, lectures: [LECTURE], initialLectureId: null }),
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe("A restored Ask draft", () => {
  it("keeps its lecture picked after it was sent unchanged", () => {
    const { result } = restore(LECTURE.id);
    act(() => clearSentAskDraft(COURSE_ID, undefined, QUESTION));
    expect(result.current.question).toBe("");
    expect(result.current.scope).toBe(LECTURE.id);
  });

  it("falls back to all lectures when its lecture is not in the course any more", () => {
    const { result } = restore(LECTURE.id + 1);
    expect(result.current.question).toBe(QUESTION);
    expect(result.current.scope).toBeNull();
  });
});

describe("The Ask composer", () => {
  it("follows a new lecture link after another lecture was picked", () => {
    const other = { ...LECTURE, id: LECTURE.id + 1 };
    const { result, rerender } = renderHook(
      (initialLectureId: string | null) =>
        useAskComposer({ courseId: COURSE_ID, lectures: [LECTURE, other], initialLectureId }),
      { initialProps: null as string | null },
    );
    act(() => result.current.setScope(LECTURE.id));
    act(() => clearAskDraft(COURSE_ID));
    expect(result.current.scope).toBe(LECTURE.id);
    rerender(String(other.id));
    expect(result.current.scope).toBe(other.id);
  });

  it("keeps nothing of a cleared question when the browser blocks storage", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(blocked);
    const { result, unmount } = renderHook(() =>
      useAskComposer({ courseId: COURSE_ID, lectures: [LECTURE], initialLectureId: null }),
    );
    act(() => result.current.setQuestion("אחרת"));
    expect(result.current.question).toBe("אחרת");
    act(() => result.current.setQuestion(""));
    unmount();
    vi.restoreAllMocks();
    expect(restore(LECTURE.id).result.current.question).toBe(QUESTION);
  });

  it("drops a failed send when the student moves to another course", async () => {
    serveFrame({ courses: [COURSE, { ...COURSE, id: 2 }], lectures: [LECTURE] });
    server.use(
      http.get(apiUrl("/jobs"), () => HttpResponse.json([])),
      http.post(apiUrl("/courses/1/ask"), () =>
        HttpResponse.json({ detail: "full" }, { status: 429 }),
      ),
    );
    const { router } = renderRoute(ROUTES.section(COURSE.id, "ask"));
    const box = await screen.findByRole("textbox", { name: "השאלה שלכם" });
    await userEvent.type(box, `${QUESTION}{Enter}`);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await act(() => router.navigate(ROUTES.section(2, "ask")));
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "השאלה שלכם" })).toHaveValue(""),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
