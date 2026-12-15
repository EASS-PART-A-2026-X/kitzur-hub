/**
 * "Ask the lecture" hooks: recent questions, asking, and live job progress over SSE.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, jobEventsUrl, request } from "../api/client";
import { JOB_EVENT_TYPE } from "../api/generated";
import { queryKeys } from "../api/keys";
import type { AskJob, AskLectureCreate, Job, JobEventData, JobEventType } from "../api/types";
import {
  ACTIVE_JOB_STATUSES,
  ASK_HISTORY_LIMIT,
  ASK_JOB_KIND,
  HTTP_METHOD,
  SSE_RECONNECT_MAX_MS,
  SSE_RECONNECT_MS,
} from "../config/constants";
import { isRecord } from "../lib/guards";

/** Event types that end a job's stream; a test checks these and the progress ones cover all. */
export const TERMINAL_EVENTS = [
  JOB_EVENT_TYPE.ANSWER_SAVED,
  JOB_EVENT_TYPE.TEMPLATE_SAVED,
  JOB_EVENT_TYPE.MOCK_EXAM_SAVED,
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

/**
 * Whether a job is an ask-the-lecture job.
 *
 * @param job Any job.
 * @returns True for ask_lecture jobs, narrowing the type.
 */
function isAskJob(job: Job): job is AskJob {
  return job.kind === ASK_JOB_KIND;
}

/**
 * Whether a job is still waiting or being worked on.
 *
 * @param job Any job.
 * @returns True for queued and running jobs.
 */
export function isActiveJob(job: AskJob): boolean {
  return ACTIVE_JOB_STATUSES.includes(job.status);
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
    queryFn: async (): Promise<AskJob[]> => {
      const jobs = await request(HTTP_METHOD.GET, () =>
        api.GET("/jobs", {
          params: {
            query: { course_id: courseId, kind: ASK_JOB_KIND, limit: ASK_HISTORY_LIMIT },
          },
        }),
      );
      return jobs.filter(isAskJob);
    },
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
      request(HTTP_METHOD.POST, () =>
        api.POST("/courses/{course_id}/ask", { params: { path: { course_id: courseId } }, body }),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.jobs.ask(courseId) }),
  });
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
 * @returns The new progress.
 */
function applyStep(progress: JobProgress, step: JobStep): JobProgress {
  if (step.type === JOB_EVENT_TYPE.ATTEMPT_STARTED) return { attempt: step.attempt, steps: [step] };
  const replaceable =
    step.type === JOB_EVENT_TYPE.CHARS_RECEIVED || step.type === JOB_EVENT_TYPE.QUEUED;
  const index = replaceable ? progress.steps.findIndex((s) => s.type === step.type) : -1;
  const steps =
    index >= 0 ? progress.steps.map((s, i) => (i === index ? step : s)) : [...progress.steps, step];
  return { ...progress, steps };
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
        const step = parseStep(event.data);
        if (step === null) return;
        const fresh = replaying;
        replaying = false;
        setState((prev) => ({
          jobId,
          progress: applyStep(!fresh && prev?.jobId === jobId ? prev.progress : empty, step),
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
