/**
 * Moving around and out of a lecture: the tab in the URL, the way back from the transcript,
 * deleting the lecture and taking back a removed task.
 */
import { notifications } from "@mantine/notifications";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LectureAnalysis, Task } from "../src/api/types";
import { ROUTES } from "../src/config/constants";
import { topicOfSegment } from "../src/lib/lectureAnalysis";
import { LECTURE, LECTURE_DETAIL, TASK } from "./fixtures";
import { ANALYSIS } from "./lectureAnalysisFixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const PAGE = ROUTES.lecture(1, LECTURE.id);
const FOUND: Task = {
  ...TASK,
  id: 77,
  title: "תרגיל בית 3",
  origin: "lecture",
  lecture_id: LECTURE.id,
  segment_index: 2,
  start_sec: 71,
  quote: "PATCH מעדכן",
};

/** Toasts live outside React, so they would show up in the next test. */
afterEach(() => {
  notifications.clean();
  vi.restoreAllMocks();
});

/**
 * Serve an analyzed lecture.
 *
 * @param state The analysis, which a test may replace while the page is open.
 */
function serveLecture(state: { analysis: LectureAnalysis } = { analysis: ANALYSIS }) {
  serveFrame({ lectures: [LECTURE] });
  server.use(
    http.get(apiUrl("/lectures/5"), () => HttpResponse.json(LECTURE_DETAIL)),
    http.get(apiUrl("/lectures/5/analysis"), () => HttpResponse.json(state.analysis)),
  );
}

/** Choose an action from the lecture's settings gear. @param name The action. */
async function chooseAction(name: string) {
  await userEvent.click(await screen.findByRole("button", { name: /פעולות להרצאה/ }));
  await userEvent.click(await screen.findByRole("menuitem", { name }));
}

describe("The open tab in the URL", () => {
  it("names the tab, so the same URL opens it again", async () => {
    serveLecture();
    const { router, unmount } = renderRoute(PAGE);
    await userEvent.click(await screen.findByRole("tab", { name: "יש לי שאלה" }));
    await waitFor(() => expect(router.state.location.search).toBe("?tab=ask"));
    unmount();
    renderRoute(`${PAGE}?tab=ask`);
    expect(await screen.findByRole("tab", { name: "יש לי שאלה", selected: true })).toBeVisible();
  });

  it("drops a transcript link when a tab is opened, and ignores an unknown tab", async () => {
    serveLecture();
    const { router, unmount } = renderRoute(`${PAGE}?seg=2`);
    await screen.findByRole("list", { name: "תמלול" });
    await userEvent.click(screen.getByRole("tab", { name: "תרגול" }));
    await waitFor(() => expect(router.state.location.search).toBe("?tab=exercise"));
    unmount();
    renderRoute(`${PAGE}?tab=nothing`);
    expect(await screen.findByRole("tab", { name: "סיכום ההרצאה", selected: true })).toBeVisible();
  });
});

describe("Back from the transcript", () => {
  it("returns to the place the transcript was opened from", async () => {
    serveLecture();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    renderRoute(PAGE);
    const radar = await screen.findByRole("region", { name: "רמזים למבחן" });
    vi.spyOn(window, "scrollY", "get").mockReturnValue(1234);
    await userEvent.click(within(radar).getByRole("button", { name: "מעבר לתמלול בדקה 1:11" }));
    const popup = await screen.findByRole("dialog");
    await userEvent.click(within(popup).getByRole("button", { name: /תמלול/ }));
    expect(await screen.findByRole("heading", { name: "התמלול המלא" })).toBeInTheDocument();
    scrollTo.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "חזרה לסיכום" }));
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith({ top: 1234, behavior: "instant" }));
  });

  it("returns to the topic of the linked block after a reload", async () => {
    serveLecture();
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    renderRoute(`${PAGE}?seg=2`);
    await screen.findByRole("list", { name: "תמלול" });
    // The topics come from the analysis, which loads beside the transcript.
    await screen.findByRole("button", { name: /PATCH מול PUT/ });
    await userEvent.click(screen.getByRole("button", { name: "חזרה לסיכום" }));
    await screen.findByRole("region", { name: "סיכום ההרצאה" });
    await waitFor(() =>
      expect(scrolled.mock.contexts.at(-1)).toBe(document.getElementById("kh-sum-s2")),
    );
  });

  it("finds the last topic that starts at or before a block", () => {
    const sections = ANALYSIS.summary?.sections ?? [];
    expect(topicOfSegment(sections, 1)?.sectionNumber).toBe(1);
    expect(topicOfSegment(sections, 2)?.sectionNumber).toBe(2);
    expect(topicOfSegment(sections.slice(1), 1)).toBeNull();
  });
});

describe("Deleting a lecture", () => {
  it("lists what is lost with counts, then opens the list without asking for the lecture again", async () => {
    serveLecture({ analysis: { ...ANALYSIS, tasks: [FOUND] } });
    let deleted = false;
    const askedAgain: string[] = [];
    server.use(
      http.get(apiUrl("/lectures/5"), ({ request }) => {
        if (deleted) askedAgain.push(request.url);
        return deleted
          ? HttpResponse.json({ detail: "gone" }, { status: 404 })
          : HttpResponse.json(LECTURE_DETAIL);
      }),
      http.get(apiUrl("/courses/1/practice/summary"), ({ request }) =>
        HttpResponse.json({
          questions: new URL(request.url).searchParams.get("lecture_id") === "5" ? 4 : 99,
          attempted_questions: 0,
          attempts: 0,
          correct_attempts: 0,
          accuracy: null,
        }),
      ),
      http.delete(apiUrl("/lectures/5"), () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderRoute(PAGE);
    await chooseAction("מחיקה");
    const dialog = await screen.findByRole("dialog", { name: "מחיקת הרצאה" });
    const list = within(dialog).getByRole("list", { name: "מה יימחק עם ההרצאה" });
    expect(await within(list).findByText("4 שאלות תרגול וההתקדמות בהן")).toBeInTheDocument();
    expect(within(list).getByText("התמלול (3 קטעים)")).toBeInTheDocument();
    expect(within(list).getByText("הסיכום")).toBeInTheDocument();
    expect(within(list).getByText("שני רמזים למבחן")).toBeInTheDocument();
    expect(within(dialog).getByText(/משימות שנמצאו בהרצאה יישארו/)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    expect(await screen.findByText("ההרצאה נמחקה.")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe(ROUTES.lectures(1)));
    await screen.findByRole("heading", { level: 1, name: "הרצאות" });
    expect(screen.queryByText("הפריט לא נמצא")).toBeNull();
    expect(askedAgain).toEqual([]);
  });
});

describe("Removing a task found in a lecture", () => {
  it("puts the task back on undo", async () => {
    const state: { analysis: LectureAnalysis } = { analysis: { ...ANALYSIS, tasks: [FOUND] } };
    serveLecture(state);
    let restored: unknown = null;
    server.use(
      http.delete(apiUrl("/tasks/77"), () => {
        state.analysis = ANALYSIS;
        return new HttpResponse(null, { status: 204 });
      }),
      http.post(apiUrl("/lectures/5/tasks"), async ({ request }) => {
        restored = await request.json();
        state.analysis = { ...ANALYSIS, tasks: [{ ...FOUND, id: 78 }] };
        return HttpResponse.json({ ...FOUND, id: 78 }, { status: 201 });
      }),
    );
    renderRoute(PAGE);
    const remove = { name: `הסרת המשימה ${FOUND.title}` };
    await userEvent.click(await screen.findByRole("button", remove));
    const undo = await screen.findByRole("button", { name: "ביטול הפעולה" });
    await waitFor(() => expect(screen.queryByRole("button", remove)).toBeNull());
    await userEvent.click(undo);
    expect(await screen.findByRole("button", remove)).toBeInTheDocument();
    const { title, kind, due_at, weight_pct, status, segment_index, quote } = FOUND;
    expect(restored).toEqual({ title, kind, due_at, weight_pct, status, segment_index, quote });
  });
});
