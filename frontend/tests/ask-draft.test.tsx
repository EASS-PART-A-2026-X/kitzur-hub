/**
 * Ask page UX: keeping the submitted question visible while working, preserving unsent drafts
 * per course for the browser session, and aligning the page title like other course pages.
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskJob } from "../src/api/types";
import { AskWorkspace } from "../src/components/AskWorkspace";
import { ROUTES } from "../src/config/constants";
import { clearAskDraft } from "../src/hooks/useAskDraft";
import { FakeEventSource } from "./fakeEventSource";
import { COURSE, LECTURE } from "./fixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute, renderWithProviders } from "./render";

const OTHER_LECTURE = { ...LECTURE, id: 6, title: "EASS שיעור 3: בדיקות" };
const OTHER_COURSE = { ...COURSE, id: 2, name: "אלגוריתמים 1", code: "ALG1" };

/**
 * Build an ask_lecture job.
 *
 * @param overrides Fields to change.
 * @returns The job.
 */
function askJob(overrides: Partial<AskJob> = {}): AskJob {
  return {
    id: 7,
    kind: "ask_lecture",
    status: "running",
    course_id: 1,
    attempt: 1,
    input: { question: "מה ההבדל בין PATCH ל-PUT?", lecture_id: null },
    result: null,
    error: null,
    created_at: "2026-12-08T10:00:00Z",
    finished_at: null,
    ...overrides,
  };
}

/**
 * Serve courses, lectures and a jobs handler for Ask tests.
 *
 * @param jobs Initial jobs list.
 */
function serveAsk(jobs: AskJob[]) {
  serveFrame({ courses: [COURSE, OTHER_COURSE], lectures: [LECTURE] });
  server.use(http.get(apiUrl("/jobs"), () => HttpResponse.json(jobs)));
}

/** The question box, once it is on the page. */
const questionBox = () => screen.findByRole("textbox", { name: "השאלה שלכם" });

/** The lecture picker of the course Ask page. */
const scopePicker = () => screen.getByRole("combobox", { name: "איפה לחפש" });

/**
 * Record the body of every question sent in course 1, each one refused by a full queue.
 *
 * @returns The bodies, filled as they arrive.
 */
function recordSent(): unknown[] {
  const sent: unknown[] = [];
  server.use(
    http.post(apiUrl("/courses/1/ask"), async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json({ detail: "full" }, { status: 429 });
    }),
  );
  return sent;
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe("Ask page UX", () => {
  it("keeps the question visible above the progress while Ask is working", async () => {
    const text = "איך עובד קאש ב-HTTP?";
    const jobs: AskJob[] = [];
    serveAsk(jobs);
    server.use(
      http.post(apiUrl("/courses/1/ask"), async ({ request }) => {
        const body = (await request.json()) as { question: string; lecture_id: number | null };
        jobs.unshift(askJob({ status: "queued", input: body }));
        return HttpResponse.json(jobs[0], { status: 202 });
      }),
    );

    renderRoute(ROUTES.section(1, "ask"));
    await screen.findByText(/עוד לא נשאלו שאלות/);
    const box = screen.getByRole("textbox", { name: "השאלה שלכם" });
    await userEvent.type(box, text);
    await userEvent.click(screen.getByRole("button", { name: "שליחה" }));

    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    expect(box).toHaveValue("");
    const progress = screen.getByTestId("job-progress");
    const shownQuestion = screen.getByText(text);
    expect(shownQuestion).toBeVisible();
    // The question appears before (above) the live progress card in DOM order.
    expect(
      shownQuestion.compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("keeps the unsent draft per course across navigation and clears it on success", async () => {
    const jobs: AskJob[] = [];
    serveAsk(jobs);
    server.use(
      http.post(apiUrl("/courses/1/ask"), async ({ request }) => {
        const body = (await request.json()) as { question: string; lecture_id: number | null };
        jobs.unshift(askJob({ status: "queued", input: body }));
        return HttpResponse.json(jobs[0], { status: 202 });
      }),
    );

    const { router } = renderRoute(ROUTES.section(1, "ask"));
    await screen.findByText(/עוד לא נשאלו שאלות/);
    await userEvent.type(screen.getByRole("textbox", { name: "השאלה שלכם" }), "טיוטה לקורס 1");

    // Leave Ask to Tasks, then come back: the draft is still there.
    await router.navigate(ROUTES.section(1, "tasks"));
    await screen.findByRole("heading", { level: 1, name: "המשימות שלי" });
    await router.navigate(ROUTES.section(1, "ask"));
    expect(await screen.findByRole("textbox", { name: "השאלה שלכם" })).toHaveValue("טיוטה לקורס 1");

    // Course 2 has its own separate draft.
    await router.navigate(ROUTES.section(2, "ask"));
    await screen.findByRole("link", { name: OTHER_COURSE.name });
    const course2Box = await screen.findByRole("textbox", { name: "השאלה שלכם" });
    expect(course2Box).toHaveValue("");
    await userEvent.type(course2Box, "טיוטה לקורס 2");

    // Return to course 1 and submit successfully: course 1's draft is cleared, course 2's stays.
    await router.navigate(ROUTES.section(1, "ask"));
    await screen.findByRole("link", { name: COURSE.name });
    expect(await screen.findByRole("textbox", { name: "השאלה שלכם" })).toHaveValue("טיוטה לקורס 1");
    await userEvent.click(screen.getByRole("button", { name: "שליחה" }));
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "השאלה שלכם" })).toHaveValue(""),
    );

    await router.navigate(ROUTES.section(1, "tasks"));
    await screen.findByRole("heading", { level: 1, name: "המשימות שלי" });
    await router.navigate(ROUTES.section(1, "ask"));
    expect(await screen.findByRole("textbox", { name: "השאלה שלכם" })).toHaveValue("");

    await router.navigate(ROUTES.section(2, "ask"));
    await screen.findByRole("link", { name: OTHER_COURSE.name });
    expect(await screen.findByRole("textbox", { name: "השאלה שלכם" })).toHaveValue("טיוטה לקורס 2");
  });

  it("keeps the draft when sending fails", async () => {
    serveAsk([]);
    server.use(
      http.post(apiUrl("/courses/1/ask"), () =>
        HttpResponse.json({ detail: "AI service unavailable" }, { status: 503 }),
      ),
    );
    const { router } = renderRoute(ROUTES.section(1, "ask"));
    await screen.findByText(/עוד לא נשאלו שאלות/);
    await userEvent.type(screen.getByRole("textbox", { name: "השאלה שלכם" }), "שאלה שלא נשלחה");
    await userEvent.click(screen.getByRole("button", { name: "שליחה" }));
    await screen.findByText(/שירות ה-AI לא זמין כרגע/);

    await router.navigate(ROUTES.section(1, "tasks"));
    await screen.findByRole("heading", { level: 1, name: "המשימות שלי" });
    await router.navigate(ROUTES.section(1, "ask"));
    expect(await screen.findByRole("textbox", { name: "השאלה שלכם" })).toHaveValue(
      "שאלה שלא נשלחה",
    );
  });

  it("keeps text typed while the previous question was being sent", async () => {
    serveAsk([]);
    let release = () => {};
    const reply = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.post(apiUrl("/courses/1/ask"), async () => {
        await reply;
        return HttpResponse.json(askJob({ input: { question: "ראשונה", lecture_id: null } }), {
          status: 202,
        });
      }),
    );
    renderRoute(ROUTES.section(1, "ask"));
    await screen.findByText(/עוד לא נשאלו שאלות/);
    const box = screen.getByRole("textbox", { name: "השאלה שלכם" });
    await userEvent.type(box, "ראשונה{Enter}");
    await userEvent.clear(box);
    await userEvent.type(box, "שנייה");
    release();
    // The sent question moves above the list once the send settles.
    expect(await screen.findByText("ראשונה")).toBeInTheDocument();
    expect(box).toHaveValue("שנייה");
  });

  it("drops the draft of a question that finished sending after the user left", async () => {
    serveAsk([]);
    let release = () => {};
    const reply = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.post(apiUrl("/courses/1/ask"), async () => {
        await reply;
        return HttpResponse.json(askJob(), { status: 202 });
      }),
    );
    const { router } = renderRoute(ROUTES.section(1, "ask"));
    await screen.findByText(/עוד לא נשאלו שאלות/);
    await userEvent.type(screen.getByRole("textbox", { name: "השאלה שלכם" }), "נשלחה{Enter}");
    await router.navigate(ROUTES.section(1, "tasks"));
    await screen.findByRole("heading", { level: 1, name: "המשימות שלי" });
    await router.navigate(ROUTES.section(1, "ask"));
    const box = await screen.findByRole("textbox", { name: "השאלה שלכם" });
    expect(box).toHaveValue("נשלחה");
    release();
    await waitFor(() => expect(box).toHaveValue(""));
  });

  it("drops the refusal notice when the question that caused it is answered", async () => {
    const jobs: AskJob[] = [];
    serveAsk(jobs);
    server.use(
      http.post(apiUrl("/courses/1/ask"), () => {
        jobs.push(askJob());
        return HttpResponse.json({ detail: "busy" }, { status: 409 });
      }),
    );
    renderRoute(ROUTES.section(1, "ask"));
    await screen.findByText(/עוד לא נשאלו שאלות/);
    await userEvent.type(screen.getByRole("textbox", { name: "השאלה שלכם" }), "שאלה{Enter}");
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    // The send is over (its button stopped loading), so the refusal itself is on screen.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "שליחה" })).not.toHaveAttribute("data-loading"),
    );
    expect(screen.getByText(/שאלה קודמת בקורס עוד בטיפול/)).toBeInTheDocument();
    jobs[0] = askJob({ status: "failed" });
    FakeEventSource.instances[0].emit("failed");
    await waitFor(() => expect(screen.getByRole("button", { name: "שליחה" })).toBeEnabled());
    expect(screen.queryByText(/שאלה קודמת בקורס עוד בטיפול/)).not.toBeInTheDocument();
  });

  it("does not call a question about a missing lecture a question about all lectures", async () => {
    serveAsk([askJob({ status: "failed", input: { question: "שאלה", lecture_id: 999 } })]);
    renderRoute(ROUTES.section(1, "ask"));
    expect(await screen.findByText("בהרצאה אחת")).toBeInTheDocument();
    expect(screen.queryByText("בכל ההרצאות")).not.toBeInTheDocument();
  });

  it("uses the shared narrow page layout instead of a centered ask-only title wrapper", async () => {
    serveAsk([]);
    renderRoute(ROUTES.section(1, "ask"));
    // The trail shows once the course loaded, so the heading is the page's own.
    await screen.findByRole("navigation", { name: "נתיב ניווט" });
    const heading = screen.getByRole("heading", { level: 1, name: "יש לי שאלה" });
    expect(heading.closest(".kh-ask-page")).toBeNull();
    expect(heading.closest(".kh-page-narrow")).not.toBeNull();
  });
});

describe("Ask draft scope", () => {
  it("keeps a lecture tab's draft out of other lectures and the course page", async () => {
    serveAsk([]);
    /** Open a lecture's Ask tab. @param id The lecture. */
    const openTab = (id: number) =>
      renderWithProviders(
        <AskWorkspace courseId={1} lectures={[LECTURE, OTHER_LECTURE]} fixedLectureId={id} />,
      );
    const first = openTab(5);
    await userEvent.type(await questionBox(), "על הרצאה 5");
    first.unmount();

    const second = openTab(6);
    expect(await questionBox()).toHaveValue("");
    second.unmount();

    const again = openTab(5);
    expect(await questionBox()).toHaveValue("על הרצאה 5");
    again.unmount();

    renderRoute(ROUTES.section(1, "ask"));
    expect(await questionBox()).toHaveValue("");
  });

  it("restores the picked lecture with the text and sends to it", async () => {
    serveAsk([]);
    const sent = recordSent();
    const { router } = renderRoute(ROUTES.section(1, "ask"));
    await userEvent.type(await questionBox(), "שאלה");
    await userEvent.click(scopePicker());
    await userEvent.click(await screen.findByRole("option", { name: LECTURE.title }));

    await router.navigate(ROUTES.section(1, "tasks"));
    await screen.findByRole("heading", { level: 1, name: "המשימות שלי" });
    await router.navigate(ROUTES.section(1, "ask"));
    const box = await questionBox();
    expect(box).toHaveValue("שאלה");
    expect(scopePicker()).toHaveValue(LECTURE.title);
    await userEvent.type(box, "{Enter}");
    await waitFor(() => expect(sent).toEqual([{ question: "שאלה", lecture_id: 5 }]));
  });

  it("keeps a question written for the whole course so when a link names a lecture", async () => {
    serveAsk([]);
    const { router } = renderRoute(ROUTES.section(1, "ask"));
    await userEvent.type(await questionBox(), "שאלה");
    await router.navigate(ROUTES.section(1, "tasks"));
    await screen.findByRole("heading", { level: 1, name: "המשימות שלי" });
    await router.navigate(`${ROUTES.section(1, "ask")}?lectureId=5`);
    const box = await questionBox();
    expect(scopePicker()).toHaveValue("כל ההרצאות");
    // With no draft left, the link decides.
    await userEvent.clear(box);
    await router.navigate(ROUTES.section(1, "tasks"));
    await screen.findByRole("heading", { level: 1, name: "המשימות שלי" });
    await router.navigate(`${ROUTES.section(1, "ask")}?lectureId=5`);
    await questionBox();
    await waitFor(() => expect(scopePicker()).toHaveValue(LECTURE.title));
  });

  it.each([
    ["the course page", ROUTES.section(1, "ask"), undefined],
    ["a lecture's tab", "", 5],
  ])(
    "returns to an empty box after a send that ended while away from %s",
    async (_place, path, fixed) => {
      serveAsk([]);
      let release = () => {};
      const reply = new Promise<void>((resolve) => {
        release = resolve;
      });
      let answered = false;
      server.use(
        http.post(apiUrl("/courses/1/ask"), async () => {
          await reply;
          answered = true;
          return HttpResponse.json(askJob(), { status: 202 });
        }),
      );
      /** Open the Ask place under test. */
      const open = () =>
        fixed === undefined
          ? renderRoute(path)
          : renderWithProviders(
              <AskWorkspace courseId={1} lectures={[LECTURE]} fixedLectureId={fixed} />,
            );
      const first = open();
      await screen.findByText(/עוד לא נשאלו שאלות/);
      await userEvent.type(await questionBox(), "נשלחה{Enter}");
      first.unmount();
      expect(window.sessionStorage).toHaveLength(1);
      release();
      await waitFor(() => expect(answered).toBe(true));
      await waitFor(() => expect(window.sessionStorage).toHaveLength(0));
      open();
      expect(await questionBox()).toHaveValue("");
    },
  );

  it("forgets every lecture's draft with its course", async () => {
    serveAsk([]);
    const tab = renderWithProviders(
      <AskWorkspace courseId={1} lectures={[LECTURE]} fixedLectureId={5} />,
    );
    await userEvent.type(await questionBox(), "שאלה");
    clearAskDraft(OTHER_COURSE.id);
    expect(await questionBox()).toHaveValue("שאלה");
    act(() => clearAskDraft(COURSE.id));
    await waitFor(async () => expect(await questionBox()).toHaveValue(""));
    tab.unmount();
  });
});
