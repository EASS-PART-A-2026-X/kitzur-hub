/**
 * Ask history and outcomes: questions per lecture, older ones on request, retrying a failed
 * question, a course with no lectures, and what is said while and after a question is answered.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskJob, AskLectureCreate, Lecture } from "../src/api/types";
import { AskWorkspace } from "../src/components/AskWorkspace";
import { ASK_HISTORY_PAGE } from "../src/config/constants";
import { FakeEventSource } from "./fakeEventSource";
import { LECTURE } from "./fixtures";
import { apiUrl, server } from "./msw/server";
import { renderWithProviders } from "./render";

/**
 * A finished question with a general answer.
 *
 * @param id Job id, higher is newer.
 * @param overrides Fields to change.
 * @returns The job.
 */
function job(id: number, overrides: Partial<AskJob> = {}): AskJob {
  return {
    id,
    kind: "ask_lecture",
    status: "done",
    course_id: 1,
    attempt: 1,
    input: { question: `שאלה ${id}`, lecture_id: null },
    result: { supported: false, answer: null, citations: [], general_answer: "תשובה" },
    error: null,
    created_at: "2026-12-08T10:00:00Z",
    finished_at: "2026-12-08T10:00:05Z",
    ...overrides,
  };
}

/**
 * Serve a job list the way the API pages and filters it, and collect the questions sent.
 *
 * @param jobs The course's jobs, newest first; a sent question is added as a queued job.
 * @returns The bodies sent so far.
 */
function serveJobs(jobs: AskJob[]): AskLectureCreate[] {
  const sent: AskLectureCreate[] = [];
  server.use(
    http.get(apiUrl("/jobs"), ({ request }) => {
      const query = new URL(request.url).searchParams;
      const lecture = query.get("lecture_id");
      const offset = Number(query.get("offset"));
      const found = jobs.filter((one) => lecture === null || `${one.input.lecture_id}` === lecture);
      return HttpResponse.json(found.slice(offset, offset + Number(query.get("limit"))));
    }),
    http.post<never, AskLectureCreate>(apiUrl("/courses/1/ask"), async ({ request }) => {
      const body = await request.json();
      sent.push(body);
      jobs.unshift(job(100, { status: "queued", input: body, result: null, finished_at: null }));
      return HttpResponse.json(jobs[0], { status: 202 });
    }),
  );
  return sent;
}

/**
 * Render the workspace.
 *
 * @param lectures The course's lectures.
 * @param fixedLectureId The lecture whose Ask tab it is, or undefined for the course page.
 */
function renderAsk(lectures: Lecture[], fixedLectureId?: number) {
  const element = <AskWorkspace courseId={1} lectures={lectures} fixedLectureId={fixedLectureId} />;
  renderWithProviders(<RouterProvider router={createMemoryRouter([{ path: "/", element }])} />);
}

/** The whole-course questions that fill more than the first page. @returns The jobs. */
const manyJobs = () =>
  Array.from({ length: ASK_HISTORY_PAGE + 2 }, (_, index) => job(ASK_HISTORY_PAGE + 3 - index));

const SHOW_MORE = "הצגת שאלות נוספות";
const RETRY = "נסו שוב";

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe("Ask history", () => {
  it("finds a lecture's question behind a page of newer ones on the course", async () => {
    const own = job(1, { input: { question: "על ההרצאה", lecture_id: LECTURE.id } });
    serveJobs([...manyJobs(), own]);
    renderAsk([LECTURE], LECTURE.id);
    expect(await screen.findByText("על ההרצאה")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: SHOW_MORE })).toBeNull();
  });

  it("loads older questions on request until none are left", async () => {
    serveJobs(manyJobs());
    renderAsk([LECTURE]);
    const more = await screen.findByRole("button", { name: SHOW_MORE });
    expect(screen.queryByText("שאלה 2")).toBeNull();
    await userEvent.click(more);
    expect(await screen.findByText("שאלה 2")).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(ASK_HISTORY_PAGE + 2);
    expect(screen.queryByRole("button", { name: SHOW_MORE })).toBeNull();
  });

  it("says that this lecture, not the course, has no questions yet", async () => {
    serveJobs([job(2)]);
    renderAsk([LECTURE], LECTURE.id);
    expect(await screen.findByText(/עוד לא נשאלו שאלות על ההרצאה הזו/)).toBeInTheDocument();
  });
});

describe("A failed question", () => {
  it("is sent again with the same words and lecture", async () => {
    const input = { question: "למה?", lecture_id: LECTURE.id };
    const sent = serveJobs([job(3, { status: "failed", result: null, input })]);
    renderAsk([LECTURE]);
    await userEvent.click(await screen.findByRole("button", { name: RETRY }));
    await waitFor(() => expect(sent).toEqual([input]));
    expect(await screen.findByTestId("job-progress")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: RETRY })).toBeDisabled();
  });

  it("has no retry once its lecture is gone", async () => {
    const input = { question: "למה?", lecture_id: LECTURE.id + 1 };
    serveJobs([job(3, { status: "failed", result: null, input })]);
    renderAsk([LECTURE]);
    expect(await screen.findByText("לא הצלחנו לענות על השאלה.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
  });
});

describe("Ask in a course with no lectures", () => {
  it("explains why, offers to add one, and still takes a general question", async () => {
    const sent = serveJobs([]);
    renderAsk([]);
    expect(await screen.findByText(/עדיין אין הרצאות בקורס/)).toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "השאלה שלכם" }), "מה זה API?{Enter}");
    await waitFor(() => expect(sent).toHaveLength(1));
    await userEvent.click(screen.getByRole("button", { name: "הוספת הרצאה" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("does not blame the lectures for a general answer", async () => {
    serveJobs([job(1)]);
    renderAsk([]);
    expect(await screen.findByText("לא היו הרצאות לחפש בהן")).toBeInTheDocument();
    expect(screen.queryByText("לא הוזכר בהרצאות")).toBeNull();
  });
});

describe("What a sent question says", () => {
  it("is being answered, then ready in a live region that stays", async () => {
    const jobs: AskJob[] = [];
    serveJobs(jobs);
    renderAsk([LECTURE]);
    const status = screen.getAllByRole("status")[0];
    expect(status).toBeEmptyDOMElement();
    await userEvent.type(screen.getByRole("textbox", { name: "השאלה שלכם" }), "שאלה{Enter}");
    expect(await screen.findByText(/מחפשים תשובה לשאלה שלכם/)).toBeInTheDocument();
    expect(screen.queryByText(/קודמת/)).toBeNull();
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    jobs[0] = job(100);
    FakeEventSource.instances[0].emit("answer_saved", { supported: false, citations: 0, chars: 5 });
    await waitFor(() => expect(status).toHaveTextContent("התשובה מוכנה."));
    expect(status).toBeInTheDocument();
  });

  it("is ready even when the answer came before it was seen running", async () => {
    const jobs: AskJob[] = [];
    serveJobs(jobs);
    server.use(
      http.post(apiUrl("/courses/1/ask"), () => {
        jobs.unshift(job(100));
        return HttpResponse.json(jobs[0], { status: 202 });
      }),
    );
    renderAsk([LECTURE]);
    const status = screen.getAllByRole("status")[0];
    await userEvent.type(screen.getByRole("textbox", { name: "השאלה שלכם" }), "שאלה{Enter}");
    await waitFor(() => expect(status).toHaveTextContent("התשובה מוכנה."));
  });
});
