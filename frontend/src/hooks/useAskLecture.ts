/**
 * "Ask the lecture" hooks: recent questions, asking, and live job progress over SSE.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, jobEventsUrl, request } from "../api/client";
import { queryKeys } from "../api/keys";
import type { AskLectureCreate, Job } from "../api/types";
import { ASK_HISTORY_LIMIT, SSE_RECONNECT_MAX_MS, SSE_RECONNECT_MS } from "../config/constants";

/** Event types that end a job's stream. Mirrors backend pipelines.py / queue.py. */
const TERMINAL_EVENTS = ["answer_saved", "failed"] as const;

/** Progress event types shown to the user. `heartbeat` is a keepalive and is ignored. */
const PROGRESS_EVENTS = [
  "queued",
  "attempt_started",
  "segments_retrieved",
  "ai_request_sent",
  "chars_received",
  "validator_retry",
  "retry_scheduled",
  "lease_expired",
] as const;

/** One measured step of the current attempt, built from a stored job event. */
export type JobStep =
  | { type: "queued"; position: number }
  | { type: "attempt_started" }
  | { type: "segments_retrieved"; segments: number; lectures: number }
  | { type: "ai_request_sent"; mode: "lecture" | "general" }
  | { type: "chars_received"; chars: number }
  | { type: "validator_retry"; retry: number }
  | { type: "retry_scheduled" }
  | { type: "lease_expired" };

/** Live progress of one job: its current attempt and that attempt's steps. */
export interface JobProgress {
  /** Attempt number, 0 until the first `attempt_started`. */
  attempt: number;
  /** Steps of the current attempt, oldest first. */
  steps: JobStep[];
}

/**
 * Whether a job is still waiting or being worked on.
 *
 * @param job Any job.
 * @returns True for queued and running jobs.
 */
export function isActiveJob(job: Job): boolean {
  return job.status === "queued" || job.status === "running";
}

/**
 * List the course's recent ask_lecture jobs, newest first.
 *
 * @param courseId Course id.
 * @returns The query for the jobs.
 */
export function useAskJobs(courseId: number) {
  return useQuery({
    queryKey: queryKeys.jobs.ask(courseId),
    queryFn: (): Promise<Job[]> =>
      request("GET", () =>
        api.GET("/jobs", {
          params: {
            query: { course_id: courseId, kind: "ask_lecture", limit: ASK_HISTORY_LIMIT },
          },
        }),
      ),
  });
}

/**
 * Ask a question about the course's lectures. The answer arrives as a background job.
 *
 * @param courseId Course to ask in.
 * @returns The mutation; call `mutate({ question, lecture_id })`.
 */
export function useAskLecture(courseId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AskLectureCreate): Promise<Job> =>
      request("POST", () =>
        api.POST("/courses/{course_id}/ask", { params: { path: { course_id: courseId } }, body }),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.jobs.ask(courseId) }),
  });
}

/**
 * Read a number field from event data.
 *
 * @param data Parsed event data.
 * @param key Field name.
 * @returns The number, or 0 when missing.
 */
function numberField(data: Record<string, unknown>, key: string): number {
  const value = data[key];
  return typeof value === "number" ? value : 0;
}

/**
 * Turn one stored event into a step of the current attempt.
 *
 * @param type Event type.
 * @param data Event data.
 * @returns The step.
 */
function toStep(type: (typeof PROGRESS_EVENTS)[number], data: Record<string, unknown>): JobStep {
  switch (type) {
    case "queued":
      return { type, position: numberField(data, "position") };
    case "segments_retrieved":
      return {
        type,
        segments: numberField(data, "segments"),
        lectures: numberField(data, "lectures"),
      };
    case "ai_request_sent":
      return { type, mode: data.mode === "general" ? "general" : "lecture" };
    case "chars_received":
      return { type, chars: numberField(data, "chars") };
    case "validator_retry":
      return { type, retry: numberField(data, "retry") };
    default:
      return { type };
  }
}

/**
 * Apply one event to a job's progress.
 *
 * Developer note: a retried job starts over from retrieval, so `attempt_started`
 * drops the steps of the failed attempt; showing its old segment and character
 * counts next to the new ones would mix two different runs. `chars_received`
 * arrives once per streamed chunk, so it replaces the previous count in place.
 *
 * @param progress Progress so far.
 * @param step The new step.
 * @param attempt The attempt number carried by `attempt_started`.
 * @returns The new progress.
 */
function applyStep(progress: JobProgress, step: JobStep, attempt: number): JobProgress {
  if (step.type === "attempt_started") return { attempt, steps: [step] };
  const replaceable = step.type === "chars_received" || step.type === "queued";
  const index = replaceable ? progress.steps.findIndex((s) => s.type === step.type) : -1;
  const steps =
    index >= 0 ? progress.steps.map((s, i) => (i === index ? step : s)) : [...progress.steps, step];
  return { ...progress, steps };
}

/**
 * Parse an SSE message's JSON body into event data.
 *
 * @param raw The message's `data` string.
 * @returns The event's `data` object, or an empty one when malformed.
 */
function parseEventData(raw: string): Record<string, unknown> {
  try {
    const body: unknown = JSON.parse(raw);
    if (typeof body !== "object" || body === null || !("data" in body)) return {};
    const { data } = body;
    return typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Follow a job's stored progress events over Server-Sent Events.
 *
 * Developer note: the backend sends named events (`event: <type>`), which
 * EventSource never delivers to `onmessage`, so each type gets its own listener.
 * The stream replays every stored event from the start, which is what makes a
 * page reload rebuild the same progress. A terminal event closes the stream and
 * refetches the job lists, so the saved answer or error replaces the progress.
 * EventSource retries a dropped connection by itself, but gives up for good on a
 * non-stream answer such as nginx's 502 while the backend restarts. Then the lists
 * are refetched and the stream is reopened after a wait that doubles on every
 * failure in a row (capped), so a long outage does not hammer the proxy; any
 * delivered event resets it. The full replay rebuilds the progress from scratch.
 *
 * @param jobId Job to follow, or null for none.
 * @returns The job's live progress, or null when there is no job.
 */
export function useJobEvents(jobId: number | null): JobProgress | null {
  const client = useQueryClient();
  const [state, setState] = useState<{ jobId: number; progress: JobProgress } | null>(null);
  const [connection, setConnection] = useState(0);
  const failures = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new connection number reopens the stream
  useEffect(() => {
    if (jobId === null) return;
    const source = new EventSource(jobEventsUrl(jobId));
    const refetchJobs = () => client.invalidateQueries({ queryKey: queryKeys.jobs.all });
    const empty: JobProgress = { attempt: 0, steps: [] };
    let replaying = true;
    let ended = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    for (const type of PROGRESS_EVENTS) {
      source.addEventListener(type, (event: MessageEvent<string>) => {
        failures.current = 0;
        const data = parseEventData(event.data);
        const step = toStep(type, data);
        const fresh = replaying;
        replaying = false;
        setState((prev) => ({
          jobId,
          progress: applyStep(
            !fresh && prev?.jobId === jobId ? prev.progress : empty,
            step,
            numberField(data, "attempt"),
          ),
        }));
      });
    }
    for (const type of TERMINAL_EVENTS) {
      source.addEventListener(type, () => {
        ended = true;
        source.close();
        void refetchJobs();
      });
    }
    source.addEventListener("error", () => {
      if (ended || source.readyState !== EventSource.CLOSED) return;
      void refetchJobs();
      const wait = Math.min(SSE_RECONNECT_MS * 2 ** failures.current, SSE_RECONNECT_MAX_MS);
      failures.current += 1;
      retry = setTimeout(() => setConnection((n) => n + 1), wait);
    });
    return () => {
      clearTimeout(retry);
      source.close();
    };
  }, [jobId, client, connection]);

  if (jobId === null) return null;
  return state?.jobId === jobId ? state.progress : { attempt: 0, steps: [] };
}
