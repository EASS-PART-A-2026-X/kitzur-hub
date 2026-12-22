/**
 * Shared course-level background job follower: reads the newest job of one kind from `/jobs`,
 * connects SSE progress while it is active, invalidates the target resource when a tracked job
 * finishes, and signals when `/jobs` settles after a 409 conflict.
 */
import {
  type UseMutationResult,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { api, request } from "../api/client";
import { isConflict } from "../api/errors";
import { JOB_STATUS } from "../api/generated";
import type { Job, JobKind } from "../api/types";
import { ACTIVE_JOB_STATUSES, HTTP_METHOD } from "../config/constants";
import { type JobProgress, useJobEvents } from "./useJobEvents";

/** Options for following one course-scoped background job kind. */
interface CourseJobOptions<TJob extends Job, TVars> {
  courseId: number;
  kind: JobKind;
  /** Cache key for the newest-job query. */
  jobsKey: readonly unknown[];
  /** Narrow a generic job from `/jobs` to this kind. */
  isKind: (job: Job) => job is TJob;
  /** Enqueue a new job of this kind (202 with the job). */
  startJob: (vars: TVars) => Promise<Job>;
  /** Cache key to invalidate once a tracked job reaches `done`. */
  doneKey: readonly unknown[];
  /** More cache keys the finished job wrote to, invalidated together with `doneKey`. */
  alsoDoneKeys?: readonly (readonly unknown[])[];
  /** Called once per tracked job that reaches `done`, after the keys are invalidated. */
  onDone?: (job: TJob) => void;
  /**
   * How many of the course's newest jobs of this kind to read; 1 unless `isKind` keeps only
   * some of them (for example one lecture's jobs), so the newest kept one is still in the page.
   */
  limit?: number;
}

/** The course's newest job of one kind, its live progress, its start mutation and conflict tick. */
interface CourseJob<TJob extends Job, TVars> {
  /** The newest job of this kind, or null when none ran yet. */
  latest: TJob | null;
  /** The job list was read, or failed to load; until then `latest` is not known. */
  loaded: boolean;
  /** Live progress while the newest job is queued or running, else null. */
  progress: JobProgress | null;
  /** Starts a job; its error goes through `useErrorMessage`. */
  start: UseMutationResult<Job, Error, TVars>;
  /** Increments once `/jobs` finishes refetching after a 409 conflict. */
  conflictSettled: number;
}

/**
 * Follow one course-scoped job kind across reloads, SSE completion and 409 conflicts.
 *
 * Developer note: reading the newest job from `/jobs` reconnects to a running job after a
 * reload. `doneKey` is invalidated only when a job this page saw active, started itself, or
 * discovered as a newer `done` job right after a 409 conflict reaches `JOB_STATUS.DONE`. A job
 * that was already finished when the page opened needs no refetch, and a failed job changes no
 * saved resource.
 *
 * @param options The course, kind, query keys, type guard and start function.
 * @returns The newest job, its live progress, the start mutation and the conflict settle counter.
 */
export function useCourseJob<TJob extends Job, TVars = void>(
  options: CourseJobOptions<TJob, TVars>,
): CourseJob<TJob, TVars> {
  const {
    courseId,
    kind,
    jobsKey,
    isKind,
    startJob,
    doneKey,
    alsoDoneKeys = [],
    onDone,
    limit = 1,
  } = options;
  const client = useQueryClient();
  const jobs = useQuery({
    queryKey: jobsKey,
    queryFn: async (): Promise<TJob[]> => {
      const list = await request(HTTP_METHOD.GET, () =>
        api.GET("/jobs", {
          params: { query: { course_id: courseId, kind, limit } },
        }),
      );
      return list.filter(isKind);
    },
  });

  const latest = jobs.data?.[0] ?? null;
  const latestRef = useRef(latest);
  latestRef.current = latest;
  const doneKeysRef = useRef([doneKey, ...alsoDoneKeys]);
  doneKeysRef.current = [doneKey, ...alsoDoneKeys];
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const [conflictSettled, setConflictSettled] = useState(0);
  const hadConflict = useRef(false);
  const conflictBaseline = useRef<number | null>(null);
  const lastConflictSettled = useRef(0);

  const start = useMutation({
    mutationFn: startJob,
    onError: (error) => {
      if (isConflict(error)) {
        hadConflict.current = true;
        conflictBaseline.current = latestRef.current?.id ?? null;
      }
    },
    onSettled: async (_data, error) => {
      await client.invalidateQueries({ queryKey: jobsKey });
      if (isConflict(error)) setConflictSettled((n) => n + 1);
    },
  });

  const active = latest !== null && ACTIVE_JOB_STATUSES.includes(latest.status);
  const progress = useJobEvents(active ? latest.id : null);
  const followed = useRef<number | null>(null);
  const refreshed = useRef<number | null>(null);
  const started = start.data?.id ?? null;

  // Before paint, so `onDone` can replace the view without a frame of the outdated one.
  useLayoutEffect(() => {
    const settledAfterConflict = conflictSettled !== lastConflictSettled.current;
    if (latest === null) {
      if (settledAfterConflict) {
        lastConflictSettled.current = conflictSettled;
        hadConflict.current = false;
      }
      return;
    }
    if (active) {
      followed.current = latest.id;
      hadConflict.current = false;
      if (settledAfterConflict) lastConflictSettled.current = conflictSettled;
      return;
    }
    const afterConflict = hadConflict.current && latest.id !== conflictBaseline.current;
    if (settledAfterConflict) {
      lastConflictSettled.current = conflictSettled;
      hadConflict.current = false;
    }
    if (latest.status !== JOB_STATUS.DONE || refreshed.current === latest.id) return;
    if (latest.id !== followed.current && latest.id !== started && !afterConflict) return;
    refreshed.current = latest.id;
    for (const queryKey of doneKeysRef.current) void client.invalidateQueries({ queryKey });
    onDoneRef.current?.(latest);
  }, [latest, active, started, conflictSettled, client]);

  return { latest, loaded: !jobs.isPending, progress, start, conflictSettled };
}
