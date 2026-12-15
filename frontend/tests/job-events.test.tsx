/**
 * Job progress over SSE: how steps fold into progress, and reconnect backoff per job.
 */
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "../src/app/Providers";
import { createQueryClient } from "../src/app/queryClient";
import { applyStep, type JobProgress, type JobStep, useJobEvents } from "../src/hooks/useJobEvents";
import { FakeEventSource } from "./fakeEventSource";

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
