/**
 * Exam template hooks: read, save, confirm and delete the course's template, and extract it
 * from past exams as a background job with live progress.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, request } from "../api/client";
import { queryKeys } from "../api/keys";
import type {
  ExamTemplatePublic,
  ExamTemplatePut,
  ExamTemplateState,
  ExtractTemplateJob,
  Job,
} from "../api/types";
import { EXTRACT_TEMPLATE_JOB_KIND, HTTP_METHOD } from "../config/constants";
import { useCourseJob } from "./useCourseJob";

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

/**
 * Follow the course's template extraction.
 *
 * @param courseId Course id.
 * @returns The newest job, its live progress, the start mutation and conflict settle counter.
 */
export function useTemplateExtraction(courseId: number) {
  return useCourseJob({
    courseId,
    kind: EXTRACT_TEMPLATE_JOB_KIND,
    jobsKey: queryKeys.jobs.extractTemplate(courseId),
    isKind: isExtractJob,
    startJob: (): Promise<Job> =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/courses/{course_id}/exam-template/extract", {
          params: { path: { course_id: courseId } },
        }),
      ),
    doneKey: queryKeys.examTemplate(courseId),
  });
}
