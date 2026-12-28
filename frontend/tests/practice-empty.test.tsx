/**
 * Practice where questions are missing: counts and closed choices in the setup, a lecture's
 * first questions created with one button, and a course without lectures.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JOB_EVENT_TYPE, JOB_STATUS } from "../src/api/generated";
import type { GeneratePracticeJob, Lecture, PracticeLectureCount } from "../src/api/types";
import { FakeEventSource } from "./fakeEventSource";
import { LECTURE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { openSetup } from "./practiceActions";
import { CHOICE_Q, practiceJob } from "./practiceFixtures";
import { renderRoute } from "./render";

const PAGE = "/courses/1/practice";
const EMPTY_LECTURE: Lecture = { ...LECTURE, id: 6, title: "הרצאה בלי שאלות" };
const NO_TRANSCRIPT: Lecture = { ...LECTURE, id: 7, title: "הרצאה בלי תמלול", segment_count: 0 };
const COUNTS: PracticeLectureCount[] = [
  { lecture_id: LECTURE.id, questions: 4, answer_types: { choice: 3, final: 0, rubric: 1 } },
];
const CREATE = "יצירת 10 שאלות מההרצאה";

/** Serve a course where only one of three lectures has questions. @returns The generate bodies. */
function serveCourse(lectures: Lecture[] = [LECTURE, EMPTY_LECTURE, NO_TRANSCRIPT]) {
  const sent: unknown[] = [];
  let jobs: GeneratePracticeJob[] = [];
  serveFrame({ lectures });
  server.use(
    http.get(apiUrl("/courses/1/practice/counts"), () => HttpResponse.json(COUNTS)),
    http.get(apiUrl("/courses/1/practice/summary"), () =>
      HttpResponse.json({
        questions: 4,
        attempted_questions: 0,
        attempts: 0,
        correct_attempts: 0,
        accuracy: null,
      }),
    ),
    http.get(apiUrl("/courses/1/practice"), ({ request }) => {
      const empty = new URL(request.url).searchParams.get("lecture_id") === "6";
      return HttpResponse.json(empty && jobs[0]?.status !== JOB_STATUS.DONE ? [] : [CHOICE_Q]);
    }),
    http.get(apiUrl("/jobs"), () => HttpResponse.json(jobs)),
    http.post(apiUrl("/courses/1/practice/generate"), async ({ request }) => {
      const input = (await request.json()) as GeneratePracticeJob["input"];
      sent.push(input);
      jobs = [practiceJob({ input })];
      return HttpResponse.json(jobs[0], { status: 202 });
    }),
  );
  /** End the generation. @param status How. @param event The event that tells the page. */
  const end = async (status: GeneratePracticeJob["status"], event: string) => {
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    jobs = jobs.map((job) => ({ ...job, status }));
    FakeEventSource.instances[0].emit(event);
  };
  return { sent, end };
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => vi.unstubAllGlobals());

describe("the setup of existing questions", () => {
  it("counts every choice and closes the ones that lead nowhere", async () => {
    serveCourse();
    renderRoute(PAGE);
    await openSetup();
    expect(await screen.findByRole("radio", { name: /^תשובה קצרה\s*0$/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /^שאלה אמריקאית\s*3$/ })).toBeEnabled();
    await userEvent.click(screen.getByRole("combobox", { name: "על איזו הרצאה לתרגל?" }));
    expect(
      await screen.findByRole("option", { name: new RegExp(`${LECTURE.title}.*4 שאלות`) }),
    ).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /בלי תמלול.*אין שאלות/ })).toHaveAttribute(
      "data-combobox-disabled",
      "true",
    );
  });

  it("offers to create questions for a lecture without any, instead of starting", async () => {
    const { sent } = serveCourse();
    renderRoute(PAGE);
    await openSetup();
    await userEvent.click(await screen.findByRole("radio", { name: /^שאלה אמריקאית/ }));
    await userEvent.click(screen.getByRole("combobox", { name: "על איזו הרצאה לתרגל?" }));
    await userEvent.click(await screen.findByRole("option", { name: /בלי שאלות/ }));
    expect(screen.queryByRole("button", { name: "התחלת תרגול" })).toBeNull();
    // The answer type the lecture has no questions of does not stay chosen.
    expect(screen.getByRole("radio", { name: /^הכל/ })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: CREATE }));
    await waitFor(() => expect(sent).toEqual([{ lecture_id: 6, count: 10 }]));
  });
});

describe("a link to practice a lecture without questions", () => {
  it("creates them with one button and opens them", async () => {
    const { sent, end } = serveCourse();
    renderRoute(`${PAGE}?lectureId=6`);
    await userEvent.click(await screen.findByRole("button", { name: CREATE }));
    expect(await screen.findByTestId("practice-generating")).toBeInTheDocument();
    expect(sent).toEqual([{ lecture_id: 6, count: 10 }]);
    await end(JOB_STATUS.DONE, JOB_EVENT_TYPE.PRACTICE_GENERATED);
    expect(await screen.findByText(CHOICE_Q.prompt)).toBeInTheDocument();
  });

  it("says when creating them failed, and lets the student try again", async () => {
    const { end } = serveCourse();
    renderRoute(`${PAGE}?lectureId=6`);
    await userEvent.click(await screen.findByRole("button", { name: CREATE }));
    await end(JOB_STATUS.FAILED, JOB_EVENT_TYPE.FAILED);
    expect(await screen.findByText("יצירת התרגול נכשלה. אפשר לנסות שוב.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: CREATE })).toBeEnabled();
  });

  it("explains a lecture without a transcript", async () => {
    serveCourse();
    server.use(http.get(apiUrl("/courses/1/practice"), () => HttpResponse.json([])));
    renderRoute(`${PAGE}?lectureId=7`);
    expect(await screen.findByText(/בלי תמלול אי אפשר ליצור אותן/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: CREATE })).toBeNull();
  });
});

it("asks for a lecture at once in a course without any", async () => {
  serveFrame();
  renderRoute(PAGE);
  expect(await screen.findByText(/כדי ליצור תרגול צריך הרצאה עם תמלול/)).toBeInTheDocument();
  const main = within(screen.getByRole("main"));
  expect(main.queryByRole("button", { name: "יצירת תרגול חדש" })).toBeNull();
  await userEvent.click(main.getByRole("button", { name: "הוספת הרצאה" }));
  expect(await screen.findByRole("dialog", { name: "הוספת הרצאה" })).toBeInTheDocument();
});
