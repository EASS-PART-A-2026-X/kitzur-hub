/**
 * Ask the lectures page: asking, live SSE progress, reload reconnect, answers and errors.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JobEventTypeValues } from "../src/api/generated";
import type { AskJob, AskLectureResult } from "../src/api/types";
import { AskWorkspace } from "../src/components/AskWorkspace";
import { PROGRESS_EVENTS, TERMINAL_EVENTS } from "../src/hooks/useJobEvents";
import { FakeEventSource } from "./fakeEventSource";
import { LECTURE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute, renderWithProviders } from "./render";

/**
 * Build an ask_lecture job.
 *
 * @param overrides Fields to change.
 * @returns The job.
 */
function job(overrides: Partial<AskJob> = {}): AskJob {
  return {
    id: 7,
    kind: "ask_lecture",
    status: "done",
    course_id: 1,
    attempt: 1,
    input: { question: "מה ההבדל בין PATCH ל-PUT?", lecture_id: null },
    result: null,
    error: null,
    created_at: "2026-12-08T10:00:00Z",
    finished_at: "2026-12-08T10:00:05Z",
    ...overrides,
  };
}

const SUPPORTED: AskLectureResult = {
  supported: true,
  answer: "PATCH מעדכן רק את השדות שנשלחו.",
  citations: [
    {
      lecture_id: 5,
      lecture_title: LECTURE.title,
      seg_index: 2,
      start_sec: 754,
      end_sec: 800,
      speaker: "lecturer",
      quote: "PATCH מעדכן רק את השדות",
    },
  ],
  general_answer: null,
};

/**
 * Serve the course, its lectures and a mutable job list.
 *
 * @param jobs Jobs to list, newest first; tests replace items to simulate progress.
 */
function serveAsk(jobs: AskJob[]) {
  serveFrame({ lectures: [LECTURE] });
  server.use(http.get(apiUrl("/jobs"), () => HttpResponse.json(jobs)));
}

/** The single open stream, once the app has opened it. */
async function openStream(): Promise<FakeEventSource> {
  await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
  return FakeEventSource.instances[0];
}

/** The stage the loader marks as running. @param card The loader. @returns Its list item. */
const runningStage = (card: HTMLElement) => within(card).getByRole("listitem", { current: "step" });

const submitButton = () => screen.getByRole("button", { name: "שליחה" });

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe("Ask page", () => {
  it("is the first course section and shows how to start", async () => {
    serveAsk([]);
    renderRoute("/courses/1/ask");
    expect(await screen.findByText(/עוד לא נשאלו שאלות/)).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "הקורס" });
    const sections = within(nav).getAllByRole("link", { name: /שאלה|משימות|חומרי|תרגול/ });
    expect(sections[0]).toHaveTextContent("יש לי שאלה");
    expect(sections[0]).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("heading", { level: 1, name: "יש לי שאלה" })).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it("shows the question as a bordered field, like every other input", async () => {
    serveAsk([]);
    renderRoute("/courses/1/ask");
    const field = await screen.findByRole("textbox", { name: "השאלה שלכם" });
    expect(field.closest(".mantine-Input-wrapper")).toHaveAttribute("data-variant", "default");
    expect(field.closest(".kh-ask-field")).toBeInTheDocument();
  });

  it("asks, follows measured progress over SSE and renders cited answers", async () => {
    const jobs: AskJob[] = [];
    let sent: unknown = null;
    serveAsk(jobs);
    server.use(
      http.post(apiUrl("/courses/1/ask"), async ({ request }) => {
        sent = await request.json();
        jobs.unshift(job({ status: "queued", result: null, finished_at: null }));
        return HttpResponse.json(jobs[0], { status: 202 });
      }),
    );
    renderRoute("/courses/1/ask");
    await screen.findByText(/עוד לא נשאלו שאלות/);
    await userEvent.type(screen.getByRole("textbox", { name: "השאלה שלכם" }), "מה זה PATCH?");
    await userEvent.click(submitButton());

    const stream = await openStream();
    expect(sent).toEqual({ question: "מה זה PATCH?", lecture_id: null });
    expect(stream.url).toBe("/api/jobs/7/events");
    expect(submitButton()).toBeDisabled();

    stream.emit("queued", { position: 1 });
    stream.emit("attempt_started", { attempt: 1 });
    stream.emit("segments_retrieved", { segments: 3, lectures: 2 });
    stream.emit("ai_request_sent", { model: "m", mode: "lecture" });
    stream.emit("chars_received", { chars: 40 });
    stream.emit("chars_received", { chars: 120 });
    stream.emit("heartbeat");
    const card = screen.getByTestId("job-progress");
    expect(within(card).getByText("כותבים לכם תשובה")).toBeInTheDocument();
    expect(within(card).getByText("מצאנו 3 קטעים שקשורים לשאלה.")).toBeInTheDocument();
    expect(runningStage(card)).toHaveTextContent("כתיבה");

    jobs[0] = job({ result: { ...SUPPORTED } });
    stream.emit("answer_saved", { supported: true, citations: 1, chars: 120 });
    expect(await screen.findByText(SUPPORTED.answer as string)).toBeInTheDocument();
    expect(stream.readyState).toBe(FakeEventSource.CLOSED);
    expect(screen.queryByTestId("job-progress")).not.toBeInTheDocument();
    expect(screen.getByText("PATCH מעדכן רק את השדות").parentElement).toHaveTextContent("מרצה");
    expect(screen.getByRole("link", { name: "לקטע בתמלול 12:34" })).toHaveAttribute(
      "href",
      "/courses/1/lectures/5?seg=2",
    );
  });

  it("starts the stages over when a retry starts a new attempt", async () => {
    serveAsk([job({ status: "running", finished_at: null })]);
    renderRoute("/courses/1/ask");
    const stream = await openStream();
    stream.emit("attempt_started", { attempt: 1 });
    stream.emit("segments_retrieved", { segments: 4, lectures: 1 });
    stream.emit("chars_received", { chars: 50 });
    stream.emit("retry_scheduled", { attempt: 1, delay_seconds: 2, reason: "timeout" });
    const card = screen.getByTestId("job-progress");
    expect(within(card).getByText(/ננסה שוב בעצמנו/)).toBeInTheDocument();

    stream.emit("attempt_started", { attempt: 2 });
    expect(within(card).getByText(/ניסיון 2/)).toBeInTheDocument();
    expect(runningStage(card)).toHaveTextContent("חיפוש");
    expect(within(card).queryByText(/מצאנו 4 קטעים/)).not.toBeInTheDocument();
    expect(within(card).queryByText(/ננסה שוב בעצמנו/)).not.toBeInTheDocument();

    stream.emit("segments_retrieved", { segments: 0, lectures: 0 });
    stream.emit("ai_request_sent", { model: "m", mode: "general" });
    expect(within(card).getByText(/לא מצאנו קטע מתאים בהרצאות/)).toBeInTheDocument();
    expect(runningStage(card)).toHaveTextContent("חשיבה");

    stream.emit("chars_received", { chars: 20 });
    stream.emit("validator_retry", { retry: 1, reason: "quote" });
    expect(within(card).getByText("משפרים את התשובה")).toBeInTheDocument();
  });

  it("reconnects to a running job after a reload, without submitting", async () => {
    serveAsk([job({ id: 9, status: "running", finished_at: null }), job({ id: 8 })]);
    renderRoute("/courses/1/ask");
    const stream = await openStream();
    expect(stream.url).toBe("/api/jobs/9/events");
    await userEvent.type(screen.getByRole("textbox", { name: "השאלה שלכם" }), "עוד שאלה");
    expect(submitButton()).toBeDisabled();
  });

  it("reopens a stream the browser gave up on while the job is still running", async () => {
    serveAsk([job({ status: "running", finished_at: null })]);
    renderRoute("/courses/1/ask");
    const first = await openStream();
    first.emit("attempt_started", { attempt: 1 });
    first.emit("segments_retrieved", { segments: 4, lectures: 1 });
    first.emit("chars_received", { chars: 30 });
    first.fail();
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(2));
    const second = FakeEventSource.instances[1];
    expect(second.url).toBe("/api/jobs/7/events");
    second.emit("attempt_started", { attempt: 1 });
    second.emit("chars_received", { chars: 90 });
    const card = screen.getByTestId("job-progress");
    expect(within(card).getByText("כותבים לכם תשובה")).toBeInTheDocument();
    expect(within(card).queryByText(/מצאנו 4 קטעים/)).not.toBeInTheDocument();
  });

  it("waits longer after each failed reopen, and resets once events arrive", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const timers = vi.spyOn(globalThis, "setTimeout");
    /** The delay of the reconnect timer the last failure scheduled. */
    const lastWait = () => timers.mock.calls.at(-1)?.[1];
    try {
      serveAsk([job({ status: "running", finished_at: null })]);
      renderRoute("/courses/1/ask");
      (await openStream()).fail();
      expect(lastWait()).toBe(1500);
      await vi.advanceTimersByTimeAsync(1500);
      await waitFor(() => expect(FakeEventSource.instances).toHaveLength(2));
      FakeEventSource.instances[1].fail();
      expect(lastWait()).toBe(3000);
      await vi.advanceTimersByTimeAsync(3000);
      await waitFor(() => expect(FakeEventSource.instances).toHaveLength(3));
      FakeEventSource.instances[2].emit("attempt_started", { attempt: 1 });
      FakeEventSource.instances[2].fail();
      expect(lastWait()).toBe(1500);
    } finally {
      timers.mockRestore();
      vi.useRealTimers();
    }
  });

  it("explains a question refused because another one is in progress", async () => {
    serveAsk([]);
    server.use(
      http.post(apiUrl("/courses/1/ask"), () =>
        HttpResponse.json(
          { detail: "A question in this course is still in progress" },
          { status: 409 },
        ),
      ),
    );
    renderRoute("/courses/1/ask");
    await screen.findByText(/עוד לא נשאלו שאלות/);
    await userEvent.type(screen.getByRole("textbox", { name: "השאלה שלכם" }), "שאלה");
    await userEvent.click(submitButton());
    expect(await screen.findByText(/שאלה קודמת בקורס עוד בטיפול/)).toBeInTheDocument();
    expect(screen.queryByText("הפריט כבר קיים.")).not.toBeInTheDocument();
  });

  it("says when the lectures did not cover it and labels the general answer", async () => {
    const result: AskLectureResult = {
      supported: false,
      answer: null,
      citations: [],
      general_answer: "Docker מריץ קונטיינרים.",
    };
    serveAsk([job({ result: { ...result } })]);
    renderRoute("/courses/1/ask");
    expect(await screen.findByText("לא הוזכר בהרצאות")).toBeInTheDocument();
    const general = screen.getByTestId("general-answer");
    expect(within(general).getByText(/לא מתוך ההרצאות/)).toBeInTheDocument();
    expect(within(general).getByText("Docker מריץ קונטיינרים.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /לקטע בתמלול|▶/ })).not.toBeInTheDocument();
  });

  it("renders a finished answer from a typed job", async () => {
    serveAsk([job({ result: { ...SUPPORTED } })]);
    renderRoute("/courses/1/ask");
    expect(await screen.findByText("PATCH מעדכן רק את השדות")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "לקטע בתמלול 12:34" })).toBeInTheDocument();
  });

  it("every event type is either progress or terminal", () => {
    expect(new Set([...PROGRESS_EVENTS, ...TERMINAL_EVENTS])).toEqual(new Set(JobEventTypeValues));
  });

  it("ignores an event whose data names an unknown type", async () => {
    serveAsk([job({ status: "running", result: null, finished_at: null })]);
    renderRoute("/courses/1/ask");
    const stream = await openStream();
    stream.emit("attempt_started", { attempt: 1 });
    act(() => {
      const body = JSON.stringify({ seq: 2, at: "2026-12-08T10:00:00Z", data: { type: "bogus" } });
      stream.dispatchEvent(new MessageEvent("chars_received", { data: body }));
    });
    const card = screen.getByTestId("job-progress");
    expect(runningStage(card)).toHaveTextContent("חיפוש");
  });

  it("shows a failed job as an error", async () => {
    serveAsk([job({ status: "failed", error: "max attempts" })]);
    renderRoute("/courses/1/ask");
    expect(await screen.findByText(/לא הצלחנו לענות/)).toBeInTheDocument();
  });

  it("offers to check whether a question was sent when the connection drops", async () => {
    let listed = 0;
    serveAsk([]);
    server.use(
      http.get(apiUrl("/jobs"), () => {
        listed += 1;
        return HttpResponse.json([]);
      }),
      http.post(apiUrl("/courses/1/ask"), () => HttpResponse.error()),
    );
    renderRoute("/courses/1/ask");
    await screen.findByText(/עוד לא נשאלו שאלות/);
    const box = screen.getByRole("textbox", { name: "השאלה שלכם" });
    await userEvent.type(box, "שאלה");
    await userEvent.click(submitButton());
    const check = await screen.findByRole("button", { name: "בדיקה אם נשמר" });
    const before = listed;
    await userEvent.click(check);
    expect(await screen.findByText(/הנתונים בדף עודכנו/)).toBeInTheDocument();
    expect(listed).toBeGreaterThan(before);
    expect(box).toHaveValue("שאלה");
  });

  it("tells a full queue apart from an unavailable AI service", async () => {
    let status = 429;
    serveAsk([]);
    server.use(
      http.post(apiUrl("/courses/1/ask"), () =>
        status === 429
          ? HttpResponse.json(
              { detail: "Job queue is full" },
              { status, headers: { "Retry-After": "5" } },
            )
          : HttpResponse.json({ detail: "AI service unavailable" }, { status }),
      ),
    );
    renderRoute("/courses/1/ask");
    await screen.findByText(/עוד לא נשאלו שאלות/);
    await userEvent.type(screen.getByRole("textbox", { name: "השאלה שלכם" }), "שאלה");
    await userEvent.click(submitButton());
    expect(await screen.findByText("יש עומס כרגע. חכו כמה שניות ונסו שוב.")).toBeInTheDocument();

    status = 503;
    await userEvent.click(submitButton());
    expect(await screen.findByText(/שירות ה-AI לא זמין כרגע/)).toBeInTheDocument();
    expect(screen.queryByText(/יש עומס כרגע/)).not.toBeInTheDocument();
  });

  it("limits the question to the lecture given in the URL", async () => {
    let sent: unknown = null;
    serveAsk([]);
    server.use(
      http.post(apiUrl("/courses/1/ask"), async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ detail: "full" }, { status: 429 });
      }),
    );
    renderRoute("/courses/1/ask?lectureId=5");
    await screen.findByText(/עוד לא נשאלו שאלות/);
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "איפה לחפש" })).toHaveValue(LECTURE.title),
    );
    await userEvent.type(screen.getByRole("textbox", { name: "השאלה שלכם" }), "שאלה{Enter}");
    await waitFor(() => expect(sent).toEqual({ question: "שאלה", lecture_id: 5 }));
  });

  it("locks a fixed lecture: no scope picker, only that lecture's questions", async () => {
    let sent: unknown = null;
    server.use(
      http.get(apiUrl("/jobs"), ({ request }) => {
        const own = job({ id: 7, input: { question: "על ההרצאה", lecture_id: 5 } });
        const wide = job({ id: 8, input: { question: "על כל הקורס", lecture_id: null } });
        const lectureOnly = new URL(request.url).searchParams.get("lecture_id") === "5";
        return HttpResponse.json(lectureOnly ? [own] : [wide, own]);
      }),
      http.post(apiUrl("/courses/1/ask"), async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ detail: "full" }, { status: 429 });
      }),
    );
    const router = createMemoryRouter([
      { path: "/", element: <AskWorkspace courseId={1} lectures={[LECTURE]} fixedLectureId={5} /> },
    ]);
    renderWithProviders(<RouterProvider router={router} />);
    expect(await screen.findByText("על ההרצאה")).toBeInTheDocument();
    expect(screen.queryByText("על כל הקורס")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "איפה לחפש" })).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "השאלה שלכם" }), "שאלה{Enter}");
    await waitFor(() => expect(sent).toEqual({ question: "שאלה", lecture_id: 5 }));
  });
});
