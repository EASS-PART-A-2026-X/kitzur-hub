/**
 * The progressive exercise builder: each step reveals the next, "generate" starts a job, the
 * generating view follows it and the new session opens when it is done; also the lecture mode.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JOB_EVENT_TYPE, JOB_STATUS } from "../src/api/generated";
import type { JobStatus, PracticeSummary } from "../src/api/types";
import { LectureExercisePanel } from "../src/components/lecture/LectureExercisePanel";
import { ExerciseBuilder } from "../src/components/practice/ExerciseBuilder";
import { FakeEventSource } from "./fakeEventSource";
import { LECTURE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { CHOICE_Q } from "./practiceFixtures";
import { renderRoute, renderWithProviders } from "./render";

const JOB_ID = 7;
/** Longer than one job poll, so the next read of the job is awaited. */
const POLL_WAIT_MS = 4000;

const EMPTY_SUMMARY: PracticeSummary = {
  questions: 0,
  attempted_questions: 0,
  attempts: 0,
  correct_attempts: 0,
  accuracy: null,
};

/**
 * Serve the generate endpoint and the job it starts, whose status the test moves on.
 *
 * @param questions What the practice session endpoint returns.
 * @returns The bodies sent to the generate endpoint and a setter for the job's status.
 */
function serveGenerate(questions: { current: unknown[] }) {
  const sent: unknown[] = [];
  const job: { status: JobStatus } = { status: JOB_STATUS.RUNNING };
  server.use(
    http.get(apiUrl("/courses/1/practice"), () => HttpResponse.json(questions.current)),
    http.post(apiUrl("/courses/1/practice/generate"), async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json({ id: JOB_ID, status: JOB_STATUS.QUEUED }, { status: 202 });
    }),
    http.get(apiUrl(`/jobs/${JOB_ID}`), () =>
      HttpResponse.json({ id: JOB_ID, status: job.status }),
    ),
  );
  return { sent, job };
}

/** Walk the builder from "create new" to "generate", choosing choice and final, 5 questions. */
async function buildAndGenerate() {
  await userEvent.click(await screen.findByRole("button", { name: "יצירת תרגול חדש" }));
  expect(screen.getByText("אילו סוגי שאלות תרצו?")).toBeInTheDocument();
  expect(screen.queryByText("כמה שאלות ליצור?")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "תוצאה סופית" }));
  await userEvent.click(screen.getByRole("button", { name: "בחירה" }));
  expect(screen.getByRole("button", { name: "בחירה" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("כמה שאלות ליצור?")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "יצירה!" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "5" }));
  await userEvent.click(screen.getByRole("button", { name: "יצירה!" }));
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => vi.unstubAllGlobals());

describe("ExerciseBuilder on the practice page", () => {
  it("reveals each step, generates, shows the animation and opens the new session", async () => {
    const questions = { current: [] as unknown[] };
    const { sent, job } = serveGenerate(questions);
    serveFrame({ lectures: [LECTURE] });
    server.use(
      http.get(apiUrl("/courses/1/practice/summary"), () => HttpResponse.json(EMPTY_SUMMARY)),
    );
    renderRoute("/courses/1/practice");
    expect(await screen.findByText(/צרו תרגול חדש/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "תרגול שאלות קיימות" })).toBeNull();
    await buildAndGenerate();

    expect(await screen.findByTestId("practice-generating")).toBeInTheDocument();
    expect(screen.getByText("יוצרים עבורך תרגול חדש")).toBeInTheDocument();
    expect(screen.queryByText("אילו סוגי שאלות תרצו?")).toBeNull();
    expect(sent).toEqual([{ lecture_id: null, answer_types: ["choice", "final"], count: 5 }]);
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    FakeEventSource.instances[0].emit(JOB_EVENT_TYPE.CHARS_RECEIVED, { chars: 320 });
    expect(screen.getByText("התקבלו 320 תווים...")).toBeInTheDocument();

    questions.current = [CHOICE_Q];
    job.status = JOB_STATUS.DONE;
    expect(
      await screen.findByText(CHOICE_Q.prompt, {}, { timeout: POLL_WAIT_MS }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("practice-generating")).toBeNull();
  });

  it("says so when the generation job fails", async () => {
    const { job } = serveGenerate({ current: [] });
    serveFrame({ lectures: [LECTURE] });
    server.use(
      http.get(apiUrl("/courses/1/practice/summary"), () => HttpResponse.json(EMPTY_SUMMARY)),
    );
    renderRoute("/courses/1/practice");
    await buildAndGenerate();
    expect(await screen.findByTestId("practice-generating")).toBeInTheDocument();
    job.status = JOB_STATUS.FAILED;
    expect(
      await screen.findByText("יצירת התרגול נכשלה. אפשר לנסות שוב.", {}, { timeout: POLL_WAIT_MS }),
    ).toBeInTheDocument();
  });
});

describe("ExerciseBuilder in a lecture", () => {
  it("skips the lecture step and generates for the fixed lecture", async () => {
    const onGenerate = vi.fn();
    renderWithProviders(
      <ExerciseBuilder
        lectures={[LECTURE]}
        fixedLectureId={LECTURE.id}
        hasExisting={false}
        onGenerate={onGenerate}
        starting={false}
        failed={false}
        busy={false}
        initiallyExpanded
      />,
    );
    expect(screen.queryByRole("textbox", { name: "מאיזו הרצאה ליצור תרגול?" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "הוכחה ומחוון" }));
    await userEvent.click(screen.getByRole("button", { name: "10" }));
    await userEvent.click(screen.getByRole("button", { name: "יצירה!" }));
    expect(onGenerate).toHaveBeenCalledWith({
      lecture_id: LECTURE.id,
      answer_types: ["rubric"],
      count: 10,
    });
  });

  it("scrolls each new step into view as it appears", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    renderWithProviders(
      <ExerciseBuilder
        lectures={[LECTURE]}
        fixedLectureId={LECTURE.id}
        hasExisting={false}
        onGenerate={() => {}}
        starting={false}
        failed={false}
        busy={false}
        initiallyExpanded
      />,
    );
    // Opened on mount: the first step does not pull the page down to it.
    expect(scroll).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "בחירה" }));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toHaveTextContent("כמה שאלות ליצור?");
    await userEvent.click(screen.getByRole("button", { name: "5" }));
    expect(scroll).toHaveBeenCalledTimes(2);
    expect(scroll.mock.contexts[1]).toContainElement(
      screen.getByRole("button", { name: "יצירה!" }),
    );
    scroll.mockRestore();
  });

  it("opens new questions in the lecture's exercise panel once generated", async () => {
    const questions = { current: [] as unknown[] };
    const { sent, job } = serveGenerate(questions);
    renderWithProviders(
      <MemoryRouter>
        <LectureExercisePanel courseId={1} lectureId={LECTURE.id} />
      </MemoryRouter>,
    );
    await buildAndGenerate();
    expect(await screen.findByTestId("practice-generating")).toBeInTheDocument();
    expect(sent).toEqual([{ lecture_id: LECTURE.id, answer_types: ["choice", "final"], count: 5 }]);
    questions.current = [CHOICE_Q];
    job.status = JOB_STATUS.DONE;
    expect(
      await screen.findByText(CHOICE_Q.prompt, {}, { timeout: POLL_WAIT_MS }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "יצירת תרגול נוסף" })).toBeInTheDocument();
  });
});
