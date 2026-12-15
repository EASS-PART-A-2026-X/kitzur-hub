/**
 * Exams page: template extraction with live SSE progress, reconnect, conflicts and failures.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExamTemplateState, ExtractTemplateJob } from "../src/api/types";
import { TEMPLATE } from "./examFixtures";
import { FakeEventSource } from "./fakeEventSource";
import { extractJob, serveExams } from "./msw/exams";
import { apiUrl, server } from "./msw/server";
import { renderRoute } from "./render";

/** Long enough for the page's effects to run after its first data arrived. */
const SETTLE_MS = 50;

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

describe("Template extraction", () => {
  it("asks before re-extracting, then shows measured progress and the new draft", async () => {
    const state: ExamTemplateState = { template: TEMPLATE, past_exam_count: 1 };
    const jobs = [extractJob({ id: 20, status: "done", finished_at: "2026-12-14T09:00:00Z" })];
    const calls = serveExams(state, jobs);
    renderRoute("/courses/1/exams");

    await userEvent.click(await screen.findByRole("button", { name: "ערוך תבנית" }));
    await userEvent.click(await screen.findByRole("button", { name: "חלץ מחדש ממבחני עבר" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/החילוץ יחליף את התבנית הנוכחית/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "חילוץ מחדש" }));
    await waitFor(() => expect(calls.extracts).toBe(1));

    const stream = await openStream();
    expect(stream.url).toBe("/api/jobs/21/events");
    stream.emit("attempt_started", { attempt: 1 });
    stream.emit("materials_loaded", { exams: 1, newest_material_id: 3 });
    stream.emit("ai_request_sent", { model: "m", mode: "template" });
    stream.emit("chars_received", { chars: 640 });
    const progress = await screen.findByTestId("job-progress");
    expect(within(progress).getByText("מחלצים את תבנית המבחן")).toBeInTheDocument();
    expect(within(progress).getByText("נקרא מבחן עבר אחד...")).toBeInTheDocument();
    expect(within(progress).getByText("שולח את מבחני העבר למודל...")).toBeInTheDocument();
    expect(within(progress).getByText("התקבלו 640 תווים...")).toBeInTheDocument();

    // The pipeline saved a new unconfirmed draft and finished the job.
    state.template = { ...TEMPLATE, confirmed: false, updated_at: "2026-12-15T12:00:00Z" };
    jobs[0] = { ...jobs[0], status: "done", finished_at: "2026-12-15T12:00:00Z" };
    const readsBefore = calls.reads;
    stream.emit("template_saved", { questions: 2, parts: 7, total_points: 65 });
    expect(stream.readyState).toBe(FakeEventSource.CLOSED);
    await waitFor(() => expect(screen.queryByTestId("job-progress")).toBeNull());
    await waitFor(() => expect(calls.reads).toBeGreaterThan(readsBefore));
    expect(await screen.findByText("טיוטה - ממתין לאישור")).toBeInTheDocument();
  });

  it("reconnects to a running extraction after a reload", async () => {
    serveExams({ template: null, past_exam_count: 2 }, [extractJob({ status: "running" })]);
    renderRoute("/courses/1/exams");
    const stream = await openStream();
    stream.emit("materials_loaded", { exams: 2, newest_material_id: 3 });
    expect(await screen.findByText("נקראו שני מבחני עבר, מהחדש לישן...")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "צור תבנית ידנית" })).toBeDisabled();
  });

  it("explains that an extraction is already running", async () => {
    const jobs: ExtractTemplateJob[] = [];
    serveExams({ template: null, past_exam_count: 1 }, jobs);
    server.use(
      http.post(apiUrl("/courses/1/exam-template/extract"), () =>
        HttpResponse.json({ detail: "already running" }, { status: 409 }),
      ),
    );
    renderRoute("/courses/1/exams");
    const button = await screen.findByRole("button", { name: "חלץ תבנית ממבחני עבר" });
    jobs.push(extractJob({ status: "running" }));
    await userEvent.click(button);
    expect(await screen.findByText(/חילוץ קודם עדיין בעבודה/)).toBeInTheDocument();
  });

  it("clears the busy notice once the running extraction finishes", async () => {
    const state: ExamTemplateState = { template: null, past_exam_count: 1 };
    const jobs: ExtractTemplateJob[] = [];
    serveExams(state, jobs);
    server.use(
      http.post(apiUrl("/courses/1/exam-template/extract"), () =>
        HttpResponse.json({ detail: "already running" }, { status: 409 }),
      ),
    );
    renderRoute("/courses/1/exams");
    const button = await screen.findByRole("button", { name: "חלץ תבנית ממבחני עבר" });
    jobs.push(extractJob({ status: "running" }));
    await userEvent.click(button);
    expect(await screen.findByText(/חילוץ קודם עדיין בעבודה/)).toBeInTheDocument();

    const stream = await openStream();
    state.template = { ...TEMPLATE, confirmed: false };
    jobs[0] = { ...jobs[0], status: "done", finished_at: "2026-12-15T12:00:00Z" };
    stream.emit("template_saved", { questions: 2, parts: 7, total_points: 65 });
    expect(await screen.findByText("טיוטה - ממתין לאישור")).toBeInTheDocument();
    expect(screen.queryByText(/חילוץ קודם עדיין בעבודה/)).toBeNull();
  });

  it("does not refetch the template for an extraction that finished before the visit", async () => {
    const done = extractJob({ id: 20, status: "done", finished_at: "2026-12-14T09:00:00Z" });
    const calls = serveExams({ template: TEMPLATE, past_exam_count: 1 }, [done]);
    renderRoute("/courses/1/exams");
    expect(await screen.findByText("מאושר לשימוש")).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    expect(calls.reads).toBe(1);
  });

  it("reports an AI outage through the error messages", async () => {
    serveExams({ template: null, past_exam_count: 1 });
    server.use(
      http.post(apiUrl("/courses/1/exam-template/extract"), () =>
        HttpResponse.json({ detail: "down" }, { status: 503 }),
      ),
    );
    renderRoute("/courses/1/exams");
    await userEvent.click(await screen.findByRole("button", { name: "חלץ תבנית ממבחני עבר" }));
    expect(
      await screen.findByText("שירות ה-AI לא זמין כרגע. נסו שוב מאוחר יותר."),
    ).toBeInTheDocument();
  });

  it("shows a failure that came after the last save, not an older one", async () => {
    const failed = extractJob({ status: "failed", created_at: "2026-12-15T10:00:00Z" });
    serveExams({ template: TEMPLATE, past_exam_count: 1 }, [failed]);
    renderRoute("/courses/1/exams");
    expect(await screen.findByText(/החילוץ נכשל/)).toBeInTheDocument();
  });

  it("hides a failure older than the saved template", async () => {
    const failed = extractJob({ status: "failed", created_at: "2026-12-01T10:00:00Z" });
    serveExams({ template: TEMPLATE, past_exam_count: 1 }, [failed]);
    renderRoute("/courses/1/exams");
    expect(await screen.findByText("מאושר לשימוש")).toBeInTheDocument();
    expect(screen.queryByText(/החילוץ נכשל/)).toBeNull();
  });
});
