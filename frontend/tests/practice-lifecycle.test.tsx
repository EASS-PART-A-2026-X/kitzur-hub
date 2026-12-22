/**
 * Practice in real use: generation is followed across tabs, reloads, conflicts and lectures, and
 * an open round keeps its questions and the picked option while jobs finish around it.
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JOB_EVENT_TYPE, JOB_KIND, JOB_STATUS } from "../src/api/generated";
import type { AnalyzeLectureJob, JobStatus, PracticeQuestion } from "../src/api/types";
import { FakeEventSource } from "./fakeEventSource";
import { COURSE, LECTURE, LECTURE_DETAIL } from "./fixtures";
import { analyzeJob } from "./lectureAnalysisFixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { CHOICE_Q, practiceJob } from "./practiceFixtures";
import { renderRoute } from "./render";

const PRACTICE_PAGE = "/courses/1/practice";
const LECTURE_PAGE = "/courses/1/lectures/5";
const OTHER_LECTURE = { ...LECTURE, id: 6, title: "הרצאה אחרת" };
const GENERATING = "practice-generating";
const BUSY = /כבר מתבצעת יצירת תרגול אחרת בקורס/;
const FAILED = "יצירת התרגול נכשלה. אפשר לנסות שוב.";
const CREATE = "יצירת תרגול חדש";
const CREATE_MORE = "יצירת תרגול נוסף";
const OLD = { ...CHOICE_Q, id: 21, prompt: "שאלה ישנה" };
const SECOND = { ...CHOICE_Q, id: 22, prompt: "שאלה שנייה" };
const NEW = { ...CHOICE_Q, id: 31, prompt: "שאלה חדשה" };

/** What the fake backend holds; tests change it while the page is open. */
interface Backend {
  jobs: ReturnType<typeof practiceJob>[];
  analyses: AnalyzeLectureJob[];
  questions: PracticeQuestion[];
  /** The practice endpoint's requested lecture ids, in order. */
  reads: (string | null)[];
}

/**
 * Serve two courses, two lectures and the job list like the real backend: one active generation
 * per course, a second one is refused with 409.
 *
 * @param initial What the backend starts with.
 * @returns The live backend state.
 */
function serveBackend(initial: Partial<Backend> = {}): Backend {
  const state: Backend = { jobs: [], analyses: [], questions: [OLD], reads: [], ...initial };
  serveFrame({
    courses: [COURSE, { ...COURSE, id: 2, name: "קורס אחר" }],
    lectures: [LECTURE, OTHER_LECTURE],
  });
  server.use(
    http.get(apiUrl("/lectures/5"), () => HttpResponse.json(LECTURE_DETAIL)),
    http.get(apiUrl("/lectures/6"), () =>
      HttpResponse.json({ ...LECTURE_DETAIL, ...OTHER_LECTURE }),
    ),
    http.get(apiUrl("/jobs"), ({ request }) => {
      const { searchParams } = new URL(request.url);
      const all = searchParams.get("kind") === JOB_KIND.GENERATE_PRACTICE ? "jobs" : "analyses";
      const course = Number(searchParams.get("course_id"));
      return HttpResponse.json(
        state[all]
          .filter((job) => job.course_id === course)
          .slice(0, Number(searchParams.get("limit"))),
      );
    }),
    http.get(apiUrl("/courses/:id/practice"), ({ request }) => {
      state.reads.push(new URL(request.url).searchParams.get("lecture_id"));
      return HttpResponse.json(state.questions);
    }),
    http.get(apiUrl("/courses/:id/practice/summary"), () =>
      HttpResponse.json({
        questions: state.questions.length,
        attempted_questions: 0,
        attempts: 0,
        correct_attempts: 0,
        accuracy: null,
      }),
    ),
    http.post(apiUrl("/courses/1/practice/generate"), async ({ request }) => {
      const active: JobStatus[] = [JOB_STATUS.QUEUED, JOB_STATUS.RUNNING];
      if (state.jobs.some((job) => active.includes(job.status))) {
        return HttpResponse.json({ detail: "x" }, { status: 409 });
      }
      const input = (await request.json()) as ReturnType<typeof practiceJob>["input"];
      const job = practiceJob({ id: 77 + state.jobs.length, input });
      state.jobs = [job, ...state.jobs];
      return HttpResponse.json(job, { status: 202 });
    }),
  );
  return state;
}

/**
 * End the newest generation in the backend, without telling the page.
 *
 * @param state The backend.
 * @param status How it ended.
 */
function endJob(state: Backend, status: JobStatus = JOB_STATUS.DONE) {
  state.jobs = state.jobs.map((job, index) => (index === 0 ? { ...job, status } : job));
}

/**
 * Deliver an event on the newest open stream of a job.
 *
 * @param jobId The followed job.
 * @param type The event.
 */
async function emit(jobId: number, type: string) {
  /** The newest stream the page keeps open for this job. */
  const stream = () =>
    FakeEventSource.instances
      .filter(
        (source) =>
          source.url.includes(`/jobs/${jobId}/`) && source.readyState !== FakeEventSource.CLOSED,
      )
      .at(-1);
  await waitFor(() => expect(stream()).toBeDefined());
  stream()?.emit(type);
}

/**
 * Walk the builder's steps and press generate.
 *
 * @param opener The button that opens the builder.
 */
async function generate(opener: string) {
  await userEvent.click(await screen.findByRole("button", { name: opener }));
  await userEvent.click(screen.getByRole("button", { name: "בחירה" }));
  await userEvent.click(screen.getByRole("button", { name: "5" }));
  await userEvent.click(screen.getByRole("button", { name: "יצירה!" }));
}

/** Open a mode of the lecture page. @param name The mode box. */
async function openTab(name: RegExp) {
  await userEvent.click(await screen.findByRole("tab", { name }));
}

const PRACTICE_TAB = /^תרגול/;
const SUMMARY_TAB = /^סיכום ההרצאה/;

/** Pick an option of the open flashcard. */
async function pickOption() {
  await userEvent.click(await screen.findByRole("button", { name: "204" }));
}

/** Expect the old question to still be open with its picked option. */
function expectPickKept() {
  expect(screen.getByText(OLD.prompt)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "204" })).toHaveAttribute("aria-pressed", "true");
}

/** Let requests already sent by the page settle, to prove that nothing changed. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 150)));

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => vi.unstubAllGlobals());

describe("following a generation", () => {
  it("keeps showing it after a tab change and opens the new questions", async () => {
    const state = serveBackend();
    renderRoute(LECTURE_PAGE);
    await openTab(PRACTICE_TAB);
    await generate(CREATE_MORE);
    expect(await screen.findByTestId(GENERATING)).toBeInTheDocument();
    await openTab(SUMMARY_TAB);
    expect(screen.queryByTestId(GENERATING)).toBeNull();
    await openTab(PRACTICE_TAB);
    expect(await screen.findByTestId(GENERATING)).toBeInTheDocument();
    state.questions = [NEW, OLD];
    endJob(state);
    await emit(77, JOB_EVENT_TYPE.PRACTICE_GENERATED);
    expect(await screen.findByText(NEW.prompt)).toBeInTheDocument();
    expect(screen.queryByTestId(GENERATING)).toBeNull();
  });

  it("shows questions that were finished while another tab was open", async () => {
    const state = serveBackend();
    renderRoute(LECTURE_PAGE);
    await openTab(PRACTICE_TAB);
    await generate(CREATE_MORE);
    await screen.findByTestId(GENERATING);
    await openTab(SUMMARY_TAB);
    state.questions = [NEW, OLD];
    endJob(state);
    await openTab(PRACTICE_TAB);
    await emit(77, JOB_EVENT_TYPE.PRACTICE_GENERATED);
    expect(await screen.findByText(NEW.prompt)).toBeInTheDocument();
  });

  it("reconnects on the practice page after a reload and opens what was asked for", async () => {
    const state = serveBackend({ jobs: [practiceJob()] });
    renderRoute(PRACTICE_PAGE);
    expect(await screen.findByTestId(GENERATING)).toBeInTheDocument();
    state.questions = [NEW];
    endJob(state);
    await emit(77, JOB_EVENT_TYPE.PRACTICE_GENERATED);
    expect(await screen.findByText(NEW.prompt)).toBeInTheDocument();
    expect(state.reads).toEqual(["5"]);
  });

  it("follows the running job when a second start is refused", async () => {
    const state = serveBackend();
    renderRoute(PRACTICE_PAGE);
    await screen.findByRole("button", { name: CREATE });
    await settle();
    // Started from another window after this page read the job list.
    state.jobs = [practiceJob()];
    await generate(CREATE);
    expect(await screen.findByTestId(GENERATING)).toBeInTheDocument();
    state.questions = [NEW];
    endJob(state);
    await emit(77, JOB_EVENT_TYPE.PRACTICE_GENERATED);
    expect(await screen.findByText(NEW.prompt)).toBeInTheDocument();
  });

  it("shows a failure that happened while another tab was open", async () => {
    const state = serveBackend();
    renderRoute(LECTURE_PAGE);
    await openTab(PRACTICE_TAB);
    await generate(CREATE_MORE);
    await screen.findByTestId(GENERATING);
    await openTab(SUMMARY_TAB);
    endJob(state, JOB_STATUS.FAILED);
    await openTab(PRACTICE_TAB);
    await emit(77, JOB_EVENT_TYPE.FAILED);
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    expect(screen.getByText(OLD.prompt)).toBeInTheDocument();
  });

  it("reopens a dropped stream and still opens the questions", async () => {
    const state = serveBackend({ jobs: [practiceJob()] });
    renderRoute(PRACTICE_PAGE);
    await screen.findByTestId(GENERATING);
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    state.questions = [NEW];
    endJob(state);
    FakeEventSource.instances[0].fail();
    expect(await screen.findByText(NEW.prompt)).toBeInTheDocument();
  });

  it("opens no round before it knows whether a generation is running", async () => {
    const state = serveBackend({ jobs: [practiceJob()] });
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get(apiUrl("/jobs"), async () => {
        await held;
        return HttpResponse.json(state.jobs);
      }),
    );
    renderRoute(LECTURE_PAGE);
    await openTab(PRACTICE_TAB);
    await settle();
    expect(state.reads).toEqual([]);
    answer();
    expect(await screen.findByTestId(GENERATING)).toBeInTheDocument();
  });

  it("opens practice when the job list cannot be read", async () => {
    serveBackend();
    server.use(http.get(apiUrl("/jobs"), () => new HttpResponse(null, { status: 404 })));
    renderRoute(LECTURE_PAGE);
    await openTab(PRACTICE_TAB);
    expect(await screen.findByText(OLD.prompt)).toBeInTheDocument();
  });
});

describe("several lectures and courses", () => {
  it("does not show lecture A's generation as running on lecture B", async () => {
    const state = serveBackend({ jobs: [practiceJob()] });
    const { router } = renderRoute(LECTURE_PAGE);
    await openTab(PRACTICE_TAB);
    expect(await screen.findByTestId(GENERATING)).toBeInTheDocument();
    await act(() => router.navigate("/courses/1/lectures/6"));
    await openTab(PRACTICE_TAB);
    expect(await screen.findByText(OLD.prompt)).toBeInTheDocument();
    expect(screen.queryByTestId(GENERATING)).toBeNull();

    await pickOption();
    await generate(CREATE_MORE);
    expect(await screen.findByText(BUSY)).toBeInTheDocument();
    expectPickKept();
    state.questions = [NEW];
    endJob(state);
    await emit(77, JOB_EVENT_TYPE.PRACTICE_GENERATED);
    await waitFor(() => expect(screen.queryByText(BUSY)).toBeNull());
    await settle();
    expectPickKept();
  });

  it("does not carry a generation over to another course", async () => {
    serveBackend({ jobs: [practiceJob()] });
    const { router } = renderRoute(PRACTICE_PAGE);
    expect(await screen.findByTestId(GENERATING)).toBeInTheDocument();
    await act(() => router.navigate("/courses/2/practice"));
    expect(await screen.findByRole("button", { name: CREATE })).toBeInTheDocument();
    await settle();
    expect(screen.queryByTestId(GENERATING)).toBeNull();
  });
});

describe("an open round", () => {
  it("keeps its question and pick when a re-analysis finishes; the next round is new", async () => {
    const state = serveBackend({
      analyses: [analyzeJob({ status: JOB_STATUS.RUNNING })],
      questions: [OLD, SECOND],
    });
    renderRoute(LECTURE_PAGE);
    await openTab(PRACTICE_TAB);
    await pickOption();
    state.questions = [NEW, SECOND, OLD];
    state.analyses = [analyzeJob({ status: JOB_STATUS.DONE })];
    await emit(40, JOB_EVENT_TYPE.LECTURE_ANALYZED);
    await settle();
    expectPickKept();
    expect(screen.getByText("שאלה 1 מתוך 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "סיום עכשיו" }));
    expect(await screen.findByText(NEW.prompt)).toBeInTheDocument();
  });

  it("stays open when a re-analysis leaves the lecture without questions", async () => {
    const state = serveBackend({ analyses: [analyzeJob({ status: JOB_STATUS.RUNNING })] });
    renderRoute(LECTURE_PAGE);
    await openTab(PRACTICE_TAB);
    await pickOption();
    state.questions = [];
    state.analyses = [analyzeJob({ status: JOB_STATUS.DONE })];
    await emit(40, JOB_EVENT_TYPE.LECTURE_ANALYZED);
    await settle();
    expectPickKept();
  });

  it("opens the first questions a finished analysis wrote", async () => {
    const state = serveBackend({
      analyses: [analyzeJob({ status: JOB_STATUS.RUNNING })],
      questions: [],
    });
    renderRoute(LECTURE_PAGE);
    await openTab(PRACTICE_TAB);
    expect(await screen.findByRole("button", { name: CREATE })).toBeInTheDocument();
    state.questions = [NEW];
    state.analyses = [analyzeJob({ status: JOB_STATUS.DONE })];
    await emit(40, JOB_EVENT_TYPE.LECTURE_ANALYZED);
    expect(await screen.findByText(NEW.prompt)).toBeInTheDocument();
  });

  it("is not replaced by a generation started in another window", async () => {
    const state = serveBackend({ analyses: [analyzeJob({ status: JOB_STATUS.RUNNING })] });
    renderRoute(LECTURE_PAGE);
    await openTab(PRACTICE_TAB);
    await pickOption();
    state.jobs = [practiceJob()];
    // Any finished job refetches every job list, which reveals the other window's generation.
    await emit(40, JOB_EVENT_TYPE.LECTURE_ANALYZED);
    await waitFor(() =>
      expect(FakeEventSource.instances.some((s) => s.url.includes("/jobs/77/"))).toBe(true),
    );
    expectPickKept();
    state.questions = [NEW];
    endJob(state);
    await emit(77, JOB_EVENT_TYPE.PRACTICE_GENERATED);
    await settle();
    expectPickKept();
    expect(screen.queryByTestId(GENERATING)).toBeNull();
  });

  it("opened from a lecture link is not replaced when a running generation ends", async () => {
    const state = serveBackend({ jobs: [practiceJob()] });
    renderRoute(`${PRACTICE_PAGE}?lectureId=6`);
    await pickOption();
    state.questions = [NEW];
    endJob(state);
    await emit(77, JOB_EVENT_TYPE.PRACTICE_GENERATED);
    await settle();
    expectPickKept();
  });
});
