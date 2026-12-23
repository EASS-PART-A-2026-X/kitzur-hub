/**
 * A finished generation opens exactly the questions it wrote, not whatever the course has.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { JOB_EVENT_TYPE, JOB_KIND, JOB_STATUS } from "../src/api/generated";
import { FakeEventSource } from "./fakeEventSource";
import { COURSE, LECTURE, LECTURE_DETAIL } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { CHOICE_Q, practiceJob } from "./practiceFixtures";
import { renderRoute } from "./render";

const LECTURE_PAGE = "/courses/1/lectures/5";
const OLD = { ...CHOICE_Q, id: 21, prompt: "שאלה ישנה" };
const NEW = { ...CHOICE_Q, id: 31, prompt: "שאלה חדשה" };

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => vi.unstubAllGlobals());

it.each(["/courses/1/practice", LECTURE_PAGE])("opens only its questions on %s", async (page) => {
  let job = practiceJob();
  serveFrame({ courses: [COURSE], lectures: [LECTURE] });
  server.use(
    http.get(apiUrl("/lectures/5"), () => HttpResponse.json(LECTURE_DETAIL)),
    http.get(apiUrl("/jobs"), ({ request }) => {
      const kind = new URL(request.url).searchParams.get("kind");
      return HttpResponse.json(kind === JOB_KIND.GENERATE_PRACTICE ? [job] : []);
    }),
    http.get(apiUrl("/courses/1/practice"), ({ request }) => {
      const only = new URL(request.url).searchParams.getAll("question_id");
      const all = [OLD, NEW];
      return HttpResponse.json(
        only.length > 0 ? all.filter(({ id }) => only.includes(String(id))) : all,
      );
    }),
    http.get(apiUrl("/courses/1/practice/summary"), () =>
      HttpResponse.json({
        questions: 2,
        attempted_questions: 0,
        attempts: 0,
        correct_attempts: 0,
        accuracy: null,
      }),
    ),
  );
  renderRoute(page);
  if (page === LECTURE_PAGE) {
    await userEvent.click(await screen.findByRole("tab", { name: /^תרגול/ }));
  }
  await screen.findByTestId("practice-generating");
  await waitFor(() => expect(FakeEventSource.instances).not.toHaveLength(0));
  job = practiceJob({
    status: JOB_STATUS.DONE,
    result: { cards_saved: 1, question_ids: [NEW.id] },
  });
  FakeEventSource.instances.at(-1)?.emit(JOB_EVENT_TYPE.PRACTICE_GENERATED);
  expect(await screen.findByText(NEW.prompt)).toBeInTheDocument();
  expect(screen.getByText("שאלה 1 מתוך 1")).toBeInTheDocument();
});
