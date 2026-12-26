/**
 * Live progress of any background job, followed over Server-Sent Events.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { jobEventsUrl } from "../api/client";
import { JOB_EVENT_TYPE } from "../api/generated";
import { queryKeys } from "../api/keys";
import type { JobEventData, JobEventType } from "../api/types";
import { SSE_RECONNECT_MAX_MS, SSE_RECONNECT_MS } from "../config/constants";
import { isRecord } from "../lib/guards";

/** Event types that end a job's stream; a test checks these and the progress ones cover all. */
export const TERMINAL_EVENTS = [
  JOB_EVENT_TYPE.ANSWER_SAVED,
  JOB_EVENT_TYPE.TEMPLATE_SAVED,
  JOB_EVENT_TYPE.MOCK_EXAM_SAVED,
  JOB_EVENT_TYPE.LECTURE_ANALYZED,
  JOB_EVENT_TYPE.PRACTICE_GENERATED,
  JOB_EVENT_TYPE.FAILED,
] as const satisfies JobEventType[];

/** Progress event types shown to the user. `heartbeat` is a keepalive and is ignored. */
export const PROGRESS_EVENTS = [
  JOB_EVENT_TYPE.QUEUED,
  JOB_EVENT_TYPE.ATTEMPT_STARTED,
  JOB_EVENT_TYPE.SEGMENTS_RETRIEVED,
  JOB_EVENT_TYPE.AI_REQUEST_SENT,
  JOB_EVENT_TYPE.CHARS_RECEIVED,
  JOB_EVENT_TYPE.VALIDATOR_RETRY,
  JOB_EVENT_TYPE.RETRY_SCHEDULED,
  JOB_EVENT_TYPE.LEASE_EXPIRED,
  JOB_EVENT_TYPE.MATERIALS_LOADED,
  JOB_EVENT_TYPE.EXAM_PLAN_BUILT,
  JOB_EVENT_TYPE.QUESTION_STARTED,
  JOB_EVENT_TYPE.QUESTION_RETRIED,
  JOB_EVENT_TYPE.QUESTION_VERIFIED,
  JOB_EVENT_TYPE.QUESTION_DROPPED,
  JOB_EVENT_TYPE.RADAR_SCANNED,
  JOB_EVENT_TYPE.RADAR_CLASSIFIED,
  JOB_EVENT_TYPE.SUMMARY_PLAN_BUILT,
  JOB_EVENT_TYPE.CHUNK_STARTED,
  JOB_EVENT_TYPE.CHUNK_SUMMARIZED,
  JOB_EVENT_TYPE.SUMMARY_WRITTEN,
  JOB_EVENT_TYPE.CARDS_WRITTEN,
  JOB_EVENT_TYPE.TASKS_EXTRACTED,
] as const satisfies JobEventType[];

/** One measured step of the current attempt: a stored progress event's data. */
export type JobStep = Extract<JobEventData, { type: (typeof PROGRESS_EVENTS)[number] }>;

/** Live progress of one job: its current attempt and that attempt's steps. */
export interface JobProgress {
  /** Attempt number, 0 until the first `attempt_started`. */
  attempt: number;
  /** Steps of the current attempt, oldest first. */
  steps: JobStep[];
}

/** Progress before any event arrived. */
const NO_PROGRESS: JobProgress = { attempt: 0, steps: [] };

/**
 * Apply one event to a job's progress.
 *
 * Developer note: a retried job starts over, so `attempt_started` drops the steps of the
 * failed attempt; showing its old counts next to the new ones would mix two runs. `queued`
 * replaces the earlier queue position. `chars_received` arrives once per streamed chunk, so
 * it replaces the count only while it is still the newest step: once another step came in
 * between (a mock exam's next `question_started`), the new stream gets its own line instead
 * of overwriting the count of the question before it.
 *
 * @param progress Progress so far.
 * @param step The new step.
 * @returns The new progress.
 */
export function applyStep(progress: JobProgress, step: JobStep): JobProgress {
  if (step.type === JOB_EVENT_TYPE.ATTEMPT_STARTED) return { attempt: step.attempt, steps: [step] };
  const { steps } = progress;
  let index = -1;
  if (step.type === JOB_EVENT_TYPE.QUEUED) {
    index = steps.findIndex((s) => s.type === step.type);
  } else if (step.type === JOB_EVENT_TYPE.CHARS_RECEIVED && steps.at(-1)?.type === step.type) {
    index = steps.length - 1;
  }
  const next = index >= 0 ? steps.map((s, i) => (i === index ? step : s)) : [...steps, step];
  return { ...progress, steps: next };
}

/**
 * Check that a body's `data` is a progress step.
 *
 * Developer note: the backend validates every event against its model before sending, so
 * the tag is what is checked here; a terminal, unknown or newer event type is not a step.
 *
 * @param value The body's `data`.
 * @returns True when `value.type` is a progress event type.
 */
function isStep(value: unknown): value is JobStep {
  if (!isRecord(value) || !("type" in value)) return false;
  const progress: readonly unknown[] = PROGRESS_EVENTS;
  return progress.includes(value.type);
}

/**
 * Parse an SSE message's JSON body into a progress step.
 *
 * @param raw The message's `data` string.
 * @returns The step, or null when the body is malformed or not a progress event.
 */
function parseStep(raw: string): JobStep | null {
  try {
    const body: unknown = JSON.parse(raw);
    if (!isRecord(body) || !("data" in body)) return null;
    return isStep(body.data) ? body.data : null;
  } catch {
    return null;
  }
}

/**
 * Follow a job's stored progress events over Server-Sent Events.
 *
 * Developer note: the backend sends named events (`event: <type>`), which
 * EventSource never delivers to `onmessage`, so each type gets its own listener.
 * The stream replays every stored event from the start, which is what makes a
 * page reload rebuild the same progress. A terminal event closes the stream and
 * refetches the job lists, so the saved result or error replaces the progress. That
 * read can fail too (a backend restart), and no stream is left to notice, so it is
 * repeated with the same growing wait until the caller stops following the job.
 * EventSource retries a dropped connection by itself, but gives up for good on a
 * non-stream answer such as nginx's 502 while the backend restarts. Then the lists
 * are refetched and the stream is reopened after a wait that doubles on every
 * failure in a row (capped), so a long outage does not hammer the proxy; any
 * delivered event, or following another job, resets it. The full replay rebuilds
 * the progress from scratch.
 *
 * @param jobId Job to follow, or null for none.
 * @returns The job's live progress, or null when there is no job.
 */
export function useJobEvents(jobId: number | null): JobProgress | null {
  const client = useQueryClient();
  const [state, setState] = useState<{ jobId: number; progress: JobProgress } | null>(null);
  const [connection, setConnection] = useState(0);
  const failures = useRef(0);
  const followed = useRef<number | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new connection number reopens the stream
  useEffect(() => {
    if (followed.current !== jobId) {
      followed.current = jobId;
      failures.current = 0;
    }
    if (jobId === null) return;
    const source = new EventSource(jobEventsUrl(jobId));
    const refetchJobs = () => client.invalidateQueries({ queryKey: queryKeys.jobs.all });
    let replaying = true;
    let ended = false;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    /** Run an action after the next backoff wait. @param action What to do then. */
    const later = (action: () => void) => {
      const wait = Math.min(SSE_RECONNECT_MS * 2 ** failures.current, SSE_RECONNECT_MAX_MS);
      failures.current += 1;
      retry = setTimeout(action, wait);
    };
    /** Refetch the ended job until a read shows it inactive, which cleans this effect up. */
    const settle = async () => {
      await refetchJobs();
      if (!stopped) later(settle);
    };

    for (const type of PROGRESS_EVENTS) {
      source.addEventListener(type, (event: MessageEvent<string>) => {
        failures.current = 0;
        const step = parseStep(event.data);
        if (step === null) return;
        const fresh = replaying;
        replaying = false;
        setState((prev) => ({
          jobId,
          progress: applyStep(!fresh && prev?.jobId === jobId ? prev.progress : NO_PROGRESS, step),
        }));
      });
    }
    for (const type of TERMINAL_EVENTS) {
      source.addEventListener(type, () => {
        ended = true;
        failures.current = 0;
        source.close();
        void settle();
      });
    }
    source.addEventListener("error", () => {
      if (ended || source.readyState !== EventSource.CLOSED) return;
      void refetchJobs();
      later(() => setConnection((n) => n + 1));
    });
    return () => {
      stopped = true;
      clearTimeout(retry);
      source.close();
    };
  }, [jobId, client, connection]);

  if (jobId === null) return null;
  return state?.jobId === jobId ? state.progress : NO_PROGRESS;
}
