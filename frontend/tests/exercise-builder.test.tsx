/**
 * The progressive exercise builder: each step reveals the next, "generate" starts a job, the
 * generating view follows it and the new session opens when it is done; also the lecture mode.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JOB_EVENT_TYPE, JOB_STATUS } from "../src/api/generated";
import type { GeneratePracticeJob, JobStatus, PracticeSummary } from "../src/api/types";
import { LectureExercisePanel } from "../src/components/lecture/LectureExercisePanel";
import { ExerciseBuilder } from "../src/components/practice/ExerciseBuilder";
import type { GeneratePracticeRequest } from "../src/hooks/useGeneratePractice";
import { EMPTY_BUILDER_FORM } from "../src/lib/practice";
import { FakeEventSource } from "./fakeEventSource";
import { LECTURE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { CHOICE_Q, practiceJob } from "./practiceFixtures";
import { renderRoute, renderWithProviders } from "./render";

const JOB_ID = 7;
const NEWER = "הרצאה חדשה יותר";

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
 * @returns The bodies sent to the generate endpoint and a function that ends the job.
 */
function serveGenerate(questions: { current: unknown[] }) {
  const sent: unknown[] = [];
  let jobs: GeneratePracticeJob[] = [];
  /** End the job in the backend and tell the page. @param status How. @param event Its event. */
  const end = async (status: JobStatus, event: string) => {
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    jobs = jobs.map((job) => ({ ...job, status }));
    FakeEventSource.instances[0].emit(event);
  };
  server.use(
    http.get(apiUrl("/courses/1/practice"), () => HttpResponse.json(questions.current)),
    http.post(apiUrl("/courses/1/practice/generate"), async ({ request }) => {
      const input = (await request.json()) as GeneratePracticeJob["input"];
      sent.push(input);
      jobs = [practiceJob({ id: JOB_ID, input })];
      return HttpResponse.json(jobs[0], { status: 202 });
    }),
    http.get(apiUrl("/jobs"), () => HttpResponse.json(jobs)),
  );
  return { sent, end };
}

/** Walk the builder from "create new" to "generate", for 5 questions. */
async function buildAndGenerate() {
  await userEvent.click(await screen.findByRole("button", { name: "יצירת תרגול חדש" }));
  expect(screen.getByText("כמה שאלות ליצור?")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "יצירה!" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "5" }));
  await userEvent.click(screen.getByRole("button", { name: "יצירה!" }));
}

/** The builder of a fixed lecture, open on mount. @param props The generate handler. */
function OpenBuilder({ onGenerate }: { onGenerate: (request: GeneratePracticeRequest) => void }) {
  const [form, setForm] = useState({ ...EMPTY_BUILDER_FORM, expanded: true });
  return (
    <ExerciseBuilder
      courseId={1}
      form={form}
      onFormChange={setForm}
      lectures={[LECTURE]}
      fixedLectureId={LECTURE.id}
      hasExisting={false}
      onGenerate={onGenerate}
      starting={false}
      failed={false}
      busy={false}
    />
  );
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => vi.unstubAllGlobals());

describe("ExerciseBuilder on the practice page", () => {
  it("reveals each step, generates, shows the animation and opens the new session", async () => {
    const questions = { current: [] as unknown[] };
    serveFrame({ lectures: [LECTURE] });
    const { sent, end } = serveGenerate(questions);
    server.use(
      http.get(apiUrl("/courses/1/practice/summary"), () => HttpResponse.json(EMPTY_SUMMARY)),
    );
    renderRoute("/courses/1/practice");
    expect(await screen.findByText(/צרו תרגול חדש/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "תרגול שאלות קיימות" })).toBeNull();
    await buildAndGenerate();

    expect(await screen.findByTestId("practice-generating")).toBeInTheDocument();
    expect(screen.getByText("יוצרים עבורכם תרגול חדש")).toBeInTheDocument();
    expect(screen.queryByText("כמה שאלות ליצור?")).toBeNull();
    expect(sent).toEqual([{ lecture_id: LECTURE.id, count: 5 }]);
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    FakeEventSource.instances[0].emit(JOB_EVENT_TYPE.CHARS_RECEIVED, { chars: 320 });
    expect(screen.getByText("התקבלו 320 תווים...")).toBeInTheDocument();

    questions.current = [CHOICE_Q];
    await end(JOB_STATUS.DONE, JOB_EVENT_TYPE.PRACTICE_GENERATED);
    expect(await screen.findByText(CHOICE_Q.prompt)).toBeInTheDocument();
    expect(screen.queryByTestId("practice-generating")).toBeNull();
  });

  it("says so when the generation job fails, and keeps the form", async () => {
    serveFrame({ lectures: [LECTURE, { ...LECTURE, id: 6, title: NEWER }] });
    const { sent, end } = serveGenerate({ current: [] });
    server.use(
      http.get(apiUrl("/courses/1/practice/summary"), () => HttpResponse.json(EMPTY_SUMMARY)),
    );
    renderRoute("/courses/1/practice");
    await userEvent.click(await screen.findByRole("button", { name: "יצירת תרגול חדש" }));
    const picker = screen.getByRole("combobox", { name: "מאיזו הרצאה ליצור תרגול?" });
    expect(picker).toHaveValue(NEWER);
    await userEvent.click(picker);
    expect(screen.queryByRole("option", { name: "כל ההרצאות" })).toBeNull();
    await userEvent.click(await screen.findByRole("option", { name: LECTURE.title }));
    await userEvent.click(screen.getByRole("button", { name: "10" }));
    await userEvent.click(screen.getByRole("button", { name: "יצירה!" }));
    expect(await screen.findByTestId("practice-generating")).toBeInTheDocument();
    await end(JOB_STATUS.FAILED, JOB_EVENT_TYPE.FAILED);
    expect(await screen.findByText("יצירת התרגול נכשלה. אפשר לנסות שוב.")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "מאיזו הרצאה ליצור תרגול?" })).toHaveValue(
      LECTURE.title,
    );
    expect(screen.getByRole("button", { name: "10" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "יצירה!" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual({ lecture_id: LECTURE.id, count: 10 });
  });
});

describe("ExerciseBuilder in a lecture", () => {
  it("skips the lecture step and generates for the fixed lecture", async () => {
    const onGenerate = vi.fn();
    renderWithProviders(<OpenBuilder onGenerate={onGenerate} />);
    expect(screen.queryByRole("textbox", { name: "מאיזו הרצאה ליצור תרגול?" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "10" }));
    await userEvent.click(screen.getByRole("button", { name: "יצירה!" }));
    expect(onGenerate).toHaveBeenCalledWith({
      lecture_id: LECTURE.id,
      count: 10,
    });
  });

  it("scrolls each new step into view as it appears", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    renderWithProviders(<OpenBuilder onGenerate={() => {}} />);
    // Opened on mount: the first step does not pull the page down to it.
    expect(scroll).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "5" }));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toContainElement(
      screen.getByRole("button", { name: "יצירה!" }),
    );
    scroll.mockRestore();
  });

  it("opens new questions in the lecture's exercise panel once generated", async () => {
    const questions = { current: [] as unknown[] };
    const { sent, end } = serveGenerate(questions);
    renderWithProviders(
      <MemoryRouter>
        <LectureExercisePanel courseId={1} lectureId={LECTURE.id} />
      </MemoryRouter>,
    );
    await buildAndGenerate();
    expect(await screen.findByTestId("practice-generating")).toBeInTheDocument();
    expect(sent).toEqual([{ lecture_id: LECTURE.id, count: 5 }]);
    questions.current = [CHOICE_Q];
    await end(JOB_STATUS.DONE, JOB_EVENT_TYPE.PRACTICE_GENERATED);
    expect(await screen.findByText(CHOICE_Q.prompt)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "יצירת תרגול נוסף" })).toBeInTheDocument();
  });
});
