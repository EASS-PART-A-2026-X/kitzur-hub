/**
 * Job progress over SSE: how steps fold into progress, and reconnect backoff per job.
 */
import { renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "../src/app/Providers";
import { createQueryClient } from "../src/app/queryClient";
import { useCourseJob } from "../src/hooks/useCourseJob";
import { applyStep, type JobProgress, type JobStep, useJobEvents } from "../src/hooks/useJobEvents";
import { FakeEventSource } from "./fakeEventSource";
import { analyzeJob } from "./lectureAnalysisFixtures";
import { apiUrl, server } from "./msw/server";

/**
 * App providers for hook tests.
 *
 * @param props Children to wrap.
 * @returns The wrapped children.
 */
const Wrapper = ({ children }: { children: ReactNode }) => (
  <Providers queryClient={createQueryClient()} env="test">
    {children}
  </Providers>
);

/**
 * Fold steps into progress, as the stream delivers them.
 *
 * @param steps Steps in arrival order.
 * @returns The resulting progress.
 */
const fold = (steps: JobStep[]): JobProgress => steps.reduce(applyStep, { attempt: 0, steps: [] });

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => vi.unstubAllGlobals());

describe("applyStep", () => {
  it("updates a streamed count in place while it is the newest step", () => {
    const progress = fold([
      { type: "attempt_started", attempt: 1 },
      { type: "chars_received", chars: 40 },
      { type: "chars_received", chars: 120 },
    ]);
    expect(progress.steps).toEqual([
      { type: "attempt_started", attempt: 1 },
      { type: "chars_received", chars: 120 },
    ]);
  });

  it("gives each question's stream its own count", () => {
    const progress = fold([
      { type: "attempt_started", attempt: 1 },
      { type: "question_started", index: 1, total: 2, question_id: "q1", topic: "גרפים" },
      { type: "chars_received", chars: 300 },
      { type: "question_started", index: 2, total: 2, question_id: "q2", topic: "גרפים" },
      { type: "chars_received", chars: 50 },
      { type: "chars_received", chars: 90 },
    ]);
    expect(progress.steps.map((step) => step.type)).toEqual([
      "attempt_started",
      "question_started",
      "chars_received",
      "question_started",
      "chars_received",
    ]);
    expect(progress.steps[2]).toEqual({ type: "chars_received", chars: 300 });
    expect(progress.steps[4]).toEqual({ type: "chars_received", chars: 90 });
  });

  it("keeps one queue position", () => {
    const progress = fold([
      { type: "queued", position: 3 },
      { type: "queued", position: 1 },
    ]);
    expect(progress.steps).toEqual([{ type: "queued", position: 1 }]);
  });
});

describe("useJobEvents", () => {
  it("starts a new job's reconnect wait from the shortest delay", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const timers = vi.spyOn(globalThis, "setTimeout");
    /** The delay of the reconnect timer the last failure scheduled. */
    const lastWait = () => timers.mock.calls.at(-1)?.[1];
    try {
      const { rerender } = renderHook(({ jobId }) => useJobEvents(jobId), {
        wrapper: Wrapper,
        initialProps: { jobId: 1 },
      });
      FakeEventSource.instances[0].fail();
      expect(lastWait()).toBe(1500);
      await vi.advanceTimersByTimeAsync(1500);
      await waitFor(() => expect(FakeEventSource.instances).toHaveLength(2));
      FakeEventSource.instances[1].fail();
      expect(lastWait()).toBe(3000);

      rerender({ jobId: 2 });
      await waitFor(() => expect(FakeEventSource.instances).toHaveLength(3));
      const next = FakeEventSource.instances[2];
      expect(next.url).toBe("/api/jobs/2/events");
      next.fail();
      expect(lastWait()).toBe(1500);
    } finally {
      timers.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe("a job that ended while /jobs cannot be read", () => {
  const RUNNING = { ...analyzeJob(), status: "running" as const };

  /**
   * Follow a running job, then end its stream while every `/jobs` read fails.
   *
   * @returns The rendered hook, the read counter, and a switch that makes reads work again.
   */
  async function endDuringOutage() {
    const state = { reads: 0, down: false };
    server.use(
      http.get(apiUrl("/jobs"), () => {
        state.reads += 1;
        if (state.down) return new HttpResponse(null, { status: 502 });
        return HttpResponse.json([state.reads === 1 ? RUNNING : { ...RUNNING, status: "done" }]);
      }),
    );
    const hook = renderHook(
      () =>
        useCourseJob({
          courseId: 1,
          kind: RUNNING.kind,
          jobsKey: ["jobs", "test"],
          isKind: (job): job is typeof job => true,
          startJob: async () => RUNNING,
          doneKey: ["done"],
        }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    state.down = true;
    FakeEventSource.instances[0].emit("lecture_analyzed", {
      lecture_id: 5,
      sections: 1,
      radar_hits: 0,
      cards_saved: 0,
    });
    // The first read and its one automatic retry both fail.
    await waitFor(() => expect(state.reads).toBe(3), { timeout: 5000 });
    return { hook, state };
  }

  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it("keeps reading until the job is no longer active, then stops", async () => {
    const { hook, state } = await endDuringOutage();
    expect(hook.result.current.progress).not.toBeNull();
    state.down = false;
    await vi.advanceTimersByTimeAsync(3000);
    await waitFor(() => expect(hook.result.current.latest?.status).toBe("done"));
    expect(hook.result.current.progress).toBeNull();
    const settled = state.reads;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state.reads).toBe(settled);
  });

  it("stops reading once the page is left", async () => {
    const { hook, state } = await endDuringOutage();
    hook.unmount();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state.reads).toBe(3);
  });
});
