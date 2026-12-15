/**
 * Exam template hooks: read, save, confirm and delete the course's template, and extract it
 * from past exams as a background job with live progress.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api, request } from "../api/client";
import { JOB_STATUS } from "../api/generated";
import { queryKeys } from "../api/keys";
import type {
  ExamTemplatePublic,
  ExamTemplatePut,
  ExamTemplateState,
  ExtractTemplateJob,
  Job,
} from "../api/types";
import { ACTIVE_JOB_STATUSES, EXTRACT_TEMPLATE_JOB_KIND, HTTP_METHOD } from "../config/constants";
import { type JobProgress, useJobEvents } from "./useJobEvents";

/**
 * Read the course's template (or null) and how many past exams it has.
 *
 * @param courseId Course id.
 * @returns The query for the template state.
 */
export function useExamTemplate(courseId: number) {
  return useQuery({
    queryKey: queryKeys.examTemplate(courseId),
    queryFn: (): Promise<ExamTemplateState> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/exam-template", {
          params: { path: { course_id: courseId } },
        }),
      ),
  });
}

/**
 * Refetch the template after a write, whether it succeeded or not.
 *
 * @param courseId Course id.
 * @returns The invalidation function.
 */
function useInvalidateTemplate(courseId: number) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: queryKeys.examTemplate(courseId) });
}

/**
 * Create or replace the course's template, optionally confirming it at once.
 *
 * @param courseId Course id.
 * @returns The mutation; call `mutate({ spec, confirm })`.
 */
export function useSaveExamTemplate(courseId: number) {
  const invalidate = useInvalidateTemplate(courseId);
  return useMutation({
    mutationFn: (body: ExamTemplatePut): Promise<ExamTemplatePublic> =>
      request(HTTP_METHOD.PUT, () =>
        api.PUT("/courses/{course_id}/exam-template", {
          params: { path: { course_id: courseId } },
          body,
        }),
      ),
    onSettled: invalidate,
  });
}

/**
 * Mark the course's saved template as reviewed.
 *
 * @param courseId Course id.
 * @returns The mutation; call `mutate()`.
 */
export function useConfirmExamTemplate(courseId: number) {
  const invalidate = useInvalidateTemplate(courseId);
  return useMutation({
    mutationFn: (): Promise<ExamTemplatePublic> =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/courses/{course_id}/exam-template/confirm", {
          params: { path: { course_id: courseId } },
        }),
      ),
    onSettled: invalidate,
  });
}

/**
 * Delete the course's template.
 *
 * @param courseId Course id.
 * @returns The mutation; call `mutate()`.
 */
export function useDeleteExamTemplate(courseId: number) {
  const invalidate = useInvalidateTemplate(courseId);
  return useMutation({
    mutationFn: (): Promise<void> =>
      request(HTTP_METHOD.DELETE, () =>
        api.DELETE("/courses/{course_id}/exam-template", {
          params: { path: { course_id: courseId } },
        }),
      ),
    onSettled: invalidate,
  });
}

/**
 * Whether a job is an extract-template job.
 *
 * @param job Any job.
 * @returns True for extract_template jobs, narrowing the type.
 */
function isExtractJob(job: Job): job is ExtractTemplateJob {
  return job.kind === EXTRACT_TEMPLATE_JOB_KIND;
}

/** The course's newest extraction, the live progress of an active one, and how to start one. */
export interface TemplateExtraction {
  /** The newest extraction job, or null when none ran yet. */
  latest: ExtractTemplateJob | null;
  /** Live progress while the newest job is queued or running, else null. */
  progress: JobProgress | null;
  /** Starts an extraction; its error goes through `useErrorMessage`. */
  start: ReturnType<typeof useStartExtraction>;
}

/**
 * Enqueue an extraction from the course's past exams (202 with the job).
 *
 * @param courseId Course id.
 * @returns The mutation; call `mutate()`.
 */
function useStartExtraction(courseId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (): Promise<Job> =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/courses/{course_id}/exam-template/extract", {
          params: { path: { course_id: courseId } },
        }),
      ),
    onSettled: () =>
      client.invalidateQueries({ queryKey: queryKeys.jobs.extractTemplate(courseId) }),
  });
}

/**
 * Follow the course's template extraction.
 *
 * Developer note: the newest job is read from `/jobs`, so a reload reconnects to a running
 * extraction and replays its stored events. `useJobEvents` refetches every job list when the
 * stream ends; once a job this page saw running (or started) reads `done`, the template is
 * refetched so the extracted draft replaces the progress. A job that was already done when
 * the page opened is not followed: the template query loaded its result already.
 *
 * @param courseId Course id.
 * @returns The newest job, its live progress and the start mutation.
 */
export function useTemplateExtraction(courseId: number): TemplateExtraction {
  const client = useQueryClient();
  const jobs = useQuery({
    queryKey: queryKeys.jobs.extractTemplate(courseId),
    queryFn: async (): Promise<ExtractTemplateJob[]> => {
      const list = await request(HTTP_METHOD.GET, () =>
        api.GET("/jobs", {
          params: { query: { course_id: courseId, kind: EXTRACT_TEMPLATE_JOB_KIND, limit: 1 } },
        }),
      );
      return list.filter(isExtractJob);
    },
  });
  const start = useStartExtraction(courseId);
  const latest = jobs.data?.[0] ?? null;
  const active = latest !== null && ACTIVE_JOB_STATUSES.includes(latest.status);
  const progress = useJobEvents(active ? latest.id : null);
  const followed = useRef<number | null>(null);
  const refreshed = useRef<number | null>(null);
  const started = start.data?.id ?? null;

  useEffect(() => {
    if (latest === null) return;
    if (active) {
      followed.current = latest.id;
      return;
    }
    if (latest.status !== JOB_STATUS.DONE || refreshed.current === latest.id) return;
    if (latest.id !== followed.current && latest.id !== started) return;
    refreshed.current = latest.id;
    void client.invalidateQueries({ queryKey: queryKeys.examTemplate(courseId) });
  }, [latest, active, started, client, courseId]);

  return { latest, progress, start };
}
