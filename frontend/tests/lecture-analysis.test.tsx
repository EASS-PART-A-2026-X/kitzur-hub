/**
 * Lecture page analysis: mode defaults, summary and radar, the quote popup, and the analyze job
 * with live SSE progress, reconnect, conflicts, failures and the re-run confirmation.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job, LectureAnalysis } from "../src/api/types";
import { FakeEventSource } from "./fakeEventSource";
import { LECTURE, LECTURE_DETAIL } from "./fixtures";
import { ANALYSIS, analyzeJob, emptyAnalysis } from "./lectureAnalysisFixtures";
import { serveFrame } from "./msw/frame";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

const PAGE = "/courses/1/lectures/5";

/** What the page asked the server, for assertions. */
interface Calls {
  analyses: number;
  reads: number;
}

/**
 * Serve lecture 5 with an analysis and a job list that the page's analyze call changes.
 *
 * @param state The lecture's analysis; tests replace it as the pipeline would.
 * @param jobs The course's analyze jobs, newest first; an analyze call adds a queued one.
 * @param status The analyze call's answer status; 202 adds the job.
 * @returns The calls made so far.
 */
function serveLecture(state: { analysis: LectureAnalysis }, jobs: Job[] = [], status = 202): Calls {
  const calls: Calls = { analyses: 0, reads: 0 };
  serveFrame({ lectures: [LECTURE] });
  server.use(
    http.get(apiUrl("/lectures/5"), () => HttpResponse.json(LECTURE_DETAIL)),
    http.get(apiUrl("/lectures/5/analysis"), () => {
      calls.reads += 1;
      return HttpResponse.json(state.analysis);
    }),
    http.post(apiUrl("/lectures/5/analyze"), () => {
      calls.analyses += 1;
      if (status !== 202) return HttpResponse.json({ detail: "refused" }, { status });
      const job = analyzeJob();
      jobs.unshift(job);
      return HttpResponse.json(job, { status });
    }),
    http.get(apiUrl("/jobs"), () => HttpResponse.json(jobs)),
  );
  return calls;
}

const SUMMARY = "סיכום ההרצאה";

/** Find a mode box by its title (its name also holds the description). @param name The title. */
const tab = (name: string) => screen.findByRole("tab", { name: new RegExp(`^${name}`) });

/** Wait until a mode box is the selected one. @param name The mode's title. */
async function expectOpen(name: string) {
  const element = await tab(name);
  await waitFor(() => expect(element).toHaveAttribute("aria-selected", "true"));
}

/** Wait for the full transcript, which replaces the panel and selects no mode box. */
async function expectTranscript() {
  await screen.findByRole("list", { name: "תמלול" });
  for (const box of screen.getAllByRole("tab")) {
    expect(box).toHaveAttribute("aria-selected", "false");
  }
}

/**
 * Click a timestamp, then open the full transcript from the quote popup it shows.
 *
 * @param scope The region holding the timestamp.
 * @param time The timestamp's clock text.
 */
async function jumpThroughPopup(scope: HTMLElement, time: string) {
  await userEvent.click(within(scope).getByRole("button", { name: `מעבר לתמלול בדקה ${time}` }));
  const popup = await screen.findByRole("dialog", { name: "מתוך תמלול ההרצאה" });
  await userEvent.click(within(popup).getByRole("button", { name: "מעבר למיקום בתמלול המלא" }));
}

/** Open the lecture's settings gear menu. */
async function openGear() {
  await userEvent.click(await screen.findByRole("button", { name: /פעולות להרצאה/ }));
}

/** Wait for the page to open the one job stream. */
async function openStream(): Promise<FakeEventSource> {
  await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
  return FakeEventSource.instances[0];
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => vi.unstubAllGlobals());

describe("Lecture analysis tabs", () => {
  it("opens an unanalyzed lecture on its summary with the summarize invitation", async () => {
    serveLecture({ analysis: emptyAnalysis(5) });
    renderRoute(PAGE);
    await expectOpen(SUMMARY);
    const cta = await screen.findByRole("region", { name: "ההרצאה עוד לא נותחה" });
    expect(within(cta).getByRole("button", { name: "סכמו את ההרצאה" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "תמלול" })).toBeNull();
  });

  it("switches the page body with the ask and practice mode boxes", async () => {
    serveLecture({ analysis: ANALYSIS });
    server.use(http.get(apiUrl("/courses/1/practice"), () => HttpResponse.json([])));
    renderRoute(PAGE);
    await screen.findByRole("region", { name: SUMMARY });
    await userEvent.click(await tab("יש לי שאלה"));
    await expectOpen("יש לי שאלה");
    expect(await screen.findByRole("button", { name: "שליחה" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: SUMMARY })).toBeNull();

    await userEvent.click(await tab("תרגול"));
    await expectOpen("תרגול");
    expect(await screen.findByRole("button", { name: "יצירת תרגול חדש" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "שליחה" })).toBeNull();

    await userEvent.click(await tab(SUMMARY));
    expect(await screen.findByRole("region", { name: SUMMARY })).toBeInTheDocument();
  });

  it("opens an analyzed lecture on its summary and radar", async () => {
    serveLecture({ analysis: ANALYSIS });
    renderRoute(PAGE);
    await expectOpen(SUMMARY);
    const summary = await screen.findByRole("region", { name: "סיכום ההרצאה" });
    expect(within(summary).getByText(ANALYSIS.summary?.overview ?? "")).toBeInTheDocument();
    expect(within(summary).getByRole("heading", { name: "קודי סטטוס" })).toBeInTheDocument();
    expect(within(summary).getByText("2xx הצלחה")).toBeInTheDocument();
    expect(within(summary).getByText("4xx אומר שהבעיה בבקשה.")).toBeInTheDocument();
    expect(within(summary).getByText("Idempotent")).toBeInTheDocument();
    const radar = screen.getByRole("region", { name: "זה יהיה במבחן" });
    expect(within(radar).getByText("נאמר שיופיע במבחן")).toHaveClass("kh-tag-accent");
    expect(within(radar).getByText("שאלה מהכיתה")).not.toHaveClass("kh-tag-accent");
    expect(within(radar).getByRole("heading", { name: "PATCH לעומת PUT" })).toBeInTheDocument();
    expect(within(radar).getByText("המרצה אמר שזו שאלה קבועה במבחן")).toBeInTheDocument();
    await openGear();
    expect(await screen.findByRole("menuitem", { name: "ניתוח מחדש" })).toBeInTheDocument();
  });

  it("opens the first summary topic and expands another on click", async () => {
    serveLecture({ analysis: ANALYSIS });
    renderRoute(PAGE);
    const summary = await screen.findByRole("region", { name: "סיכום ההרצאה" });
    const second = within(summary).getByRole("button", { name: "פתיחת הנושא PATCH מול PUT" });
    expect(second).toHaveAttribute("aria-expanded", "false");
    expect(within(summary).queryByText("עדכון משאב")).toBeNull();
    await userEvent.click(second);
    expect(second).toHaveAttribute("aria-expanded", "true");
    expect(within(summary).getByText("עדכון משאב")).toBeInTheDocument();
    expect(within(summary).getByText("שליחה")).toBeInTheDocument();
  });

  it("keeps the radar and asks to analyze again when the old summary was removed", async () => {
    serveLecture({ analysis: { ...ANALYSIS, summary: null } });
    renderRoute(PAGE);
    const note = await screen.findByRole("region", { name: "פורמט הסיכום השתנה" });
    expect(within(note).getByRole("button", { name: "ניתוח מחדש" })).toBeEnabled();
    expect(screen.getByRole("region", { name: "זה יהיה במבחן" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "ההרצאה עוד לא נותחה" })).toBeNull();
  });

  it("notes a lecture without exam hints", async () => {
    serveLecture({ analysis: { ...ANALYSIS, radar_hits: [], card_count: 0 } });
    renderRoute(PAGE);
    expect(await screen.findByText("בהרצאה הזו לא נמצאו רמזים למבחן.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "תרגול ההרצאה" })).toBeNull();
  });

  it("previews a timestamp's quote before opening the highlighted transcript block", async () => {
    serveLecture({ analysis: ANALYSIS });
    const { router } = renderRoute(PAGE);
    const summary = await screen.findByRole("region", { name: SUMMARY });
    await userEvent.click(within(summary).getByRole("button", { name: "מעבר לתמלול בדקה 1:11" }));
    const popup = await screen.findByRole("dialog", { name: "מתוך תמלול ההרצאה" });
    expect(within(popup).getByText("PATCH מעדכן רק את השדות שנשלחו.")).toBeInTheDocument();
    expect(router.state.location.search).toBe("");
    expect(screen.queryByRole("list", { name: "תמלול" })).toBeNull();
    await userEvent.click(within(popup).getByRole("button", { name: "מעבר למיקום בתמלול המלא" }));
    await expectTranscript();
    expect(router.state.location.search).toBe("?seg=2");
    const block = await screen.findByText("PATCH מעדכן רק את השדות שנשלחו.", { selector: "span" });
    expect(block.closest("[data-highlighted]")).toHaveAttribute("data-highlighted", "true");

    await userEvent.click(screen.getByRole("button", { name: "חזרה לסיכום" }));
    await expectOpen(SUMMARY);
    const radar = await screen.findByRole("region", { name: "זה יהיה במבחן" });
    await jumpThroughPopup(radar, "1:01");
    await expectTranscript();
    const asked = await screen.findByText("מה ההבדל בין PATCH ל-PUT?", { selector: "span" });
    expect(asked.closest("[data-highlighted]")).toHaveAttribute("data-highlighted", "true");
  });

  it("returns to the same block when its timestamp is opened again", async () => {
    serveLecture({ analysis: ANALYSIS });
    renderRoute(`${PAGE}?seg=2`);
    await userEvent.click(await tab(SUMMARY));
    await jumpThroughPopup(await screen.findByRole("region", { name: SUMMARY }), "1:11");
    await expectTranscript();
  });

  it("opens a deep link on the transcript even when the lecture is analyzed", async () => {
    serveLecture({ analysis: ANALYSIS });
    renderRoute(`${PAGE}?seg=1`);
    await expectTranscript();
    const block = await screen.findByText("מה ההבדל בין PATCH ל-PUT?", { selector: "span" });
    expect(block.closest("[data-highlighted]")).toHaveAttribute("data-highlighted", "true");
  });
});

describe("Lecture analysis job", () => {
  it("analyzes with live progress, then shows the saved summary", async () => {
    const state = { analysis: emptyAnalysis(5) };
    const jobs: Job[] = [];
    const calls = serveLecture(state, jobs);
    renderRoute(PAGE);
    const cta = await screen.findByRole("region", { name: "ההרצאה עוד לא נותחה" });
    await userEvent.click(within(cta).getByRole("button", { name: "סכמו את ההרצאה" }));
    await waitFor(() => expect(calls.analyses).toBe(1));
    await expectOpen(SUMMARY);

    const stream = await openStream();
    expect(stream.url).toBe("/api/jobs/40/events");
    stream.emit("attempt_started", { attempt: 1 });
    stream.emit("radar_scanned", {
      segments: 40,
      candidates: 6,
      candidate_marks: [0.1, 0.2, 0.3, 0.5, 0.7, 0.9],
    });
    stream.emit("radar_classified", { candidates: 6, hits: 3, hit_marks: [0.1, 0.5, 0.9] });
    stream.emit("summary_plan_built", { total_chunks: 2, segments: 40, chunk_starts: [0, 920] });
    stream.emit("chunk_started", { index: 1, total: 2 });
    stream.emit("chunk_started", { index: 2, total: 2 });
    stream.emit("chunk_summarized", { index: 1, total: 2 });
    const progress = await screen.findByTestId("job-progress");
    expect(within(progress).getByText("מנתחים את ההרצאה")).toBeInTheDocument();
    expect(within(progress).getByText("3 רמזים למבחן · נבדקו: 6")).toBeInTheDocument();
    expect(within(progress).getByText("חלקים: 1 / 2")).toBeInTheDocument();
    expect(within(progress).getByRole("img", { name: "0:00: הושלם" })).toBeInTheDocument();
    expect(within(progress).getByRole("img", { name: "15:20: נכתב" })).toBeInTheDocument();
    expect(within(progress).queryByText(/תווים/)).toBeNull();
    expect(screen.queryByRole("region", { name: "ההרצאה עוד לא נותחה" })).toBeNull();

    state.analysis = ANALYSIS;
    jobs[0] = { ...jobs[0], status: "done", finished_at: "2026-12-16T10:05:00Z" };
    const readsBefore = calls.reads;
    stream.emit("lecture_analyzed", { lecture_id: 5, sections: 2, radar_hits: 2, cards_saved: 3 });
    expect(stream.readyState).toBe(FakeEventSource.CLOSED);
    await waitFor(() => expect(calls.reads).toBeGreaterThan(readsBefore));
    expect(await screen.findByRole("region", { name: SUMMARY })).toBeInTheDocument();
    expect(screen.queryByTestId("job-progress")).toBeNull();
  });

  it("reconnects to a running analysis after a reload", async () => {
    serveLecture({ analysis: { ...emptyAnalysis(5), active_job_id: 40 } }, [
      analyzeJob({ status: "running" }),
    ]);
    renderRoute(PAGE);
    const stream = await openStream();
    stream.emit("summary_plan_built", {
      total_chunks: 3,
      segments: 90,
      chunk_starts: [0, 600, 1200],
    });
    stream.emit("chunk_summarized", { index: 2, total: 3 });
    expect(await screen.findByText("חלקים: 1 / 3")).toBeInTheDocument();
    await expectOpen(SUMMARY);
    expect(screen.queryByRole("region", { name: "ההרצאה עוד לא נותחה" })).toBeNull();
  });

  it("refetches the jobs once when the analysis names a running job the list lacks", async () => {
    const jobs: Job[] = [];
    serveLecture({ analysis: { ...emptyAnalysis(5), active_job_id: 40 } }, jobs);
    let listed = 0;
    server.use(
      http.get(apiUrl("/jobs"), () => {
        listed += 1;
        return HttpResponse.json(listed === 1 ? [] : [analyzeJob({ status: "running" })]);
      }),
    );
    renderRoute(PAGE);
    const stream = await openStream();
    expect(stream.url).toBe("/api/jobs/40/events");
  });

  it("ignores another lecture's running analysis", async () => {
    const other = analyzeJob({ id: 41, status: "running", input: { lecture_id: 6 } });
    serveLecture({ analysis: emptyAnalysis(5) }, [other]);
    renderRoute(PAGE);
    await expectOpen(SUMMARY);
    expect(await screen.findByRole("region", { name: "ההרצאה עוד לא נותחה" })).toBeInTheDocument();
    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it("explains that an analysis of this lecture is already running", async () => {
    const jobs: Job[] = [];
    serveLecture({ analysis: emptyAnalysis(5) }, jobs, 409);
    renderRoute(PAGE);
    const cta = await screen.findByRole("region", { name: "ההרצאה עוד לא נותחה" });
    jobs.push(analyzeJob({ status: "running" }));
    await userEvent.click(within(cta).getByRole("button", { name: "סכמו את ההרצאה" }));
    expect(await screen.findByText(/ההרצאה כבר בניתוח/)).toBeInTheDocument();
  });

  it.each([
    [503, "שירות ה-AI לא זמין כרגע. נסו שוב מאוחר יותר."],
    [429, "יש עומס כרגע. חכו כמה שניות ונסו שוב."],
  ])("reports a refused start (%i) through the error messages", async (status, message) => {
    serveLecture({ analysis: emptyAnalysis(5) }, [], status);
    renderRoute(PAGE);
    const cta = await screen.findByRole("region", { name: "ההרצאה עוד לא נותחה" });
    await userEvent.click(within(cta).getByRole("button", { name: "סכמו את ההרצאה" }));
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it("shows a failure that came after the last save", async () => {
    serveLecture({ analysis: emptyAnalysis(5) }, [analyzeJob({ status: "failed" })]);
    renderRoute(PAGE);
    expect(await screen.findByText("ניתוח ההרצאה נכשל. אפשר לנסות שוב.")).toHaveAttribute(
      "role",
      "alert",
    );
  });

  it("hides a failure older than the saved analysis", async () => {
    const old = analyzeJob({ status: "failed", created_at: "2026-12-01T10:00:00Z" });
    serveLecture({ analysis: ANALYSIS }, [old]);
    renderRoute(PAGE);
    await screen.findByRole("region", { name: SUMMARY });
    expect(screen.queryByText(/ניתוח ההרצאה נכשל/)).toBeNull();
  });

  it("asks before running the analysis again, naming what stays", async () => {
    const calls = serveLecture({ analysis: ANALYSIS });
    renderRoute(PAGE);
    await openGear();
    await userEvent.click(await screen.findByRole("menuitem", { name: "ניתוח מחדש" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/מה שכבר עבדתם עליו/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "ביטול" }));
    expect(calls.analyses).toBe(0);

    await openGear();
    await userEvent.click(await screen.findByRole("menuitem", { name: "ניתוח מחדש" }));
    const again = await screen.findByRole("dialog");
    await userEvent.click(within(again).getByRole("button", { name: "ניתוח מחדש" }));
    await waitFor(() => expect(calls.analyses).toBe(1));
  });

  it("shows extracted lecture tasks in the summary mode and lets the student dismiss one", async () => {
    const task = {
      id: 77,
      course_id: 1,
      title: "תרגיל בית 3",
      kind: "hw" as const,
      due_at: null,
      weight_pct: null,
      status: "todo" as const,
      origin: "lecture" as const,
      lecture_id: 5,
      segment_index: 2,
      start_sec: 71,
      quote: "תרגיל בית 3 להגשה",
    };
    const state = { analysis: { ...ANALYSIS, tasks: [task] } };
    let deletedId: number | null = null;
    serveLecture(state);
    server.use(
      http.delete(apiUrl("/tasks/77"), () => {
        deletedId = 77;
        state.analysis = { ...ANALYSIS, tasks: [] };
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoute(PAGE);
    const region = await screen.findByRole("region", { name: "משימות שזוהו בהרצאה" });
    expect(within(region).getByText("תרגיל בית 3")).toBeInTheDocument();
    await userEvent.click(within(region).getByRole("button", { name: "מעבר לתמלול בדקה 1:11" }));
    expect(await screen.findByRole("dialog", { name: "מתוך תמלול ההרצאה" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(region).getByRole("button", { name: "הסרת המשימה תרגיל בית 3" }));
    await waitFor(() => expect(deletedId).toBe(77));
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "משימות שזוהו בהרצאה" })).toBeNull(),
    );
  });
});
