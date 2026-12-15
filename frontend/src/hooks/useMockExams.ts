/**
 * Mock exam hooks: the course's exams, their generation as a background job with live
 * progress, starting an attempt, an exam's attempt history and deleting an exam.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api, request } from "../api/client";
import { JOB_STATUS } from "../api/generated";
import { queryKeys } from "../api/keys";
import type {
  GenerateMockExamJob,
  Job,
  MockExamAttemptDetail,
  MockExamAttemptSummary,
  MockExamSummary,
} from "../api/types";
import { ACTIVE_JOB_STATUSES, GENERATE_MOCK_EXAM_JOB_KIND, HTTP_METHOD } from "../config/constants";
import { type JobProgress, useJobEvents } from "./useJobEvents";

/**
 * The course's mock exams, newest first, with their attempt history in numbers.
 *
 * @param courseId Course id.
 * @returns The query for the list.
 */
export function useMockExams(courseId: number) {
  return useQuery({
    queryKey: queryKeys.mockExams.byCourse(courseId),
    queryFn: (): Promise<MockExamSummary[]> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/mock-exams", {
          params: { path: { course_id: courseId } },
        }),
      ),
  });
}

/**
 * One exam's attempts, newest first.
 *
 * @param examId Mock exam id.
 * @param enabled Fetch only when the exam has attempts.
 * @returns The query for the attempts.
 */
export function useMockExamAttempts(examId: number, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.mockExams.attempts(examId),
    enabled,
    queryFn: (): Promise<MockExamAttemptSummary[]> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/mock-exams/{exam_id}/attempts", { params: { path: { exam_id: examId } } }),
      ),
  });
}

/**
 * Start an attempt; the server records when it began and returns it with its exam.
 *
 * @param courseId Course whose exam list shows the new attempt.
 * @returns The mutation; call `mutate(examId)`.
 */
export function useStartMockExam(courseId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (examId: number): Promise<MockExamAttemptDetail> =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/mock-exams/{exam_id}/attempts", { params: { path: { exam_id: examId } } }),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.mockExams.byCourse(courseId) }),
    onSuccess: (attempt) => client.setQueryData(queryKeys.mockExams.attempt(attempt.id), attempt),
  });
}

/**
 * Delete a mock exam with its attempts.
 *
 * @param courseId Course whose exam list changes.
 * @returns The mutation; call `mutate(examId)`.
 */
export function useDeleteMockExam(courseId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (examId: number): Promise<void> =>
      request(HTTP_METHOD.DELETE, () =>
        api.DELETE("/mock-exams/{exam_id}", { params: { path: { exam_id: examId } } }),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.mockExams.byCourse(courseId) }),
  });
}

/**
 * Whether a job is a mock exam generation.
 *
 * @param job Any job.
 * @returns True for generate_mock_exam jobs, narrowing the type.
 */
function isGenerateJob(job: Job): job is GenerateMockExamJob {
  return job.kind === GENERATE_MOCK_EXAM_JOB_KIND;
}

/**
 * Enqueue a mock exam generation from the confirmed template (202 with the job).
 *
 * @param courseId Course id.
 * @returns The mutation; call `mutate()`.
 */
function useStartGeneration(courseId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (): Promise<Job> =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/courses/{course_id}/mock-exams/generate", {
          params: { path: { course_id: courseId } },
          body: null,
        }),
      ),
    onSettled: () =>
      client.invalidateQueries({ queryKey: queryKeys.jobs.generateMockExam(courseId) }),
  });
}

/** The course's newest generation, the live progress of an active one, and how to start one. */
export interface MockExamGeneration {
  /** The newest generation job, or null when none ran yet. */
  latest: GenerateMockExamJob | null;
  /** Live progress while the newest job is queued or running, else null. */
  progress: JobProgress | null;
  /** Starts a generation; its error goes through `useErrorMessage`. */
  start: ReturnType<typeof useStartGeneration>;
}

/**
 * Follow the course's mock exam generation.
 *
 * Developer note: the newest job is read from `/jobs`, so a reload reconnects to a running
 * generation and replays its stored events. Once a job this page saw running (or started)
 * settles, the exam list is refetched so the new exam appears; a job that was already
 * finished when the page opened needs no refetch, the list loaded its result already.
 *
 * @param courseId Course id.
 * @returns The newest job, its live progress and the start mutation.
 */
export function useMockExamGeneration(courseId: number): MockExamGeneration {
  const client = useQueryClient();
  const jobs = useQuery({
    queryKey: queryKeys.jobs.generateMockExam(courseId),
    queryFn: async (): Promise<GenerateMockExamJob[]> => {
      const list = await request(HTTP_METHOD.GET, () =>
        api.GET("/jobs", {
          params: { query: { course_id: courseId, kind: GENERATE_MOCK_EXAM_JOB_KIND, limit: 1 } },
        }),
      );
      return list.filter(isGenerateJob);
    },
  });
  const start = useStartGeneration(courseId);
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
    if (refreshed.current === latest.id) return;
    if (latest.id !== followed.current && latest.id !== started) return;
    refreshed.current = latest.id;
    void client.invalidateQueries({ queryKey: queryKeys.mockExams.byCourse(courseId) });
  }, [latest, active, started, client, courseId]);

  return { latest, progress, start };
}

/**
 * Whether the newest generation failed, so its failure is still news.
 *
 * @param job The newest generation, if any.
 * @returns True when it failed.
 */
export function generationFailed(job: GenerateMockExamJob | null): boolean {
  return job?.status === JOB_STATUS.FAILED;
}
