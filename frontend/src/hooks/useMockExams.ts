/**
 * Mock exam hooks: the course's exams, their generation as a background job with live
 * progress, starting an attempt, an exam's attempt history and deleting an exam.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, request } from "../api/client";
import { JOB_KIND, JOB_STATUS } from "../api/generated";
import { queryKeys } from "../api/keys";
import { mockExamsQuery } from "../api/queries";
import type {
  GenerateMockExamJob,
  Job,
  MockExamAttemptDetail,
  MockExamAttemptSummary,
  MockExamPublic,
} from "../api/types";
import { HTTP_METHOD } from "../config/constants";
import { noteServerTime } from "../lib/serverClock";
import { useCourseJob } from "./useCourseJob";

/**
 * Load one mock exam without keys, for the cover page before an attempt begins.
 *
 * @param examId Mock exam id.
 * @returns The query for the exam.
 */
export function useMockExam(examId: number) {
  return useQuery({
    queryKey: queryKeys.mockExams.detail(examId),
    queryFn: (): Promise<MockExamPublic> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/mock-exams/{exam_id}", { params: { path: { exam_id: examId } } }),
      ),
  });
}

/**
 * The course's mock exams, newest first, with their attempt history in numbers.
 *
 * @param courseId Course id.
 * @returns The query for the list.
 */
export function useMockExams(courseId: number) {
  return useQuery(mockExamsQuery(courseId));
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
        noteServerTime(
          api.GET("/mock-exams/{exam_id}/attempts", { params: { path: { exam_id: examId } } }),
        ),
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
        noteServerTime(
          api.POST("/mock-exams/{exam_id}/attempts", { params: { path: { exam_id: examId } } }),
        ),
      ),
    onSettled: (_data, _error, examId) =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.mockExams.byCourse(courseId) }),
        client.invalidateQueries({ queryKey: queryKeys.mockExams.attempts(examId) }),
      ]),
    onSuccess: (attempt) => client.setQueryData(queryKeys.mockExams.attempt(attempt.id), attempt),
  });
}

/**
 * Delete a mock exam with its attempts.
 *
 * Developer note: the next exam can get the deleted one's id, so its cached cover and attempts are
 * dropped. The exam leaves the cached list first: a card still on screen would ask for the dropped
 * attempts again and get a 404.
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
    onSuccess: (_data, examId) => {
      client.setQueryData(mockExamsQuery(courseId).queryKey, (exams) =>
        exams?.filter((exam) => exam.id !== examId),
      );
      client.removeQueries({ queryKey: queryKeys.mockExams.detail(examId) });
      client.removeQueries({ queryKey: queryKeys.mockExams.attempts(examId) });
    },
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
  return job.kind === JOB_KIND.GENERATE_MOCK_EXAM;
}

/**
 * Follow the course's mock exam generation.
 *
 * @param courseId Course id.
 * @returns The newest job, its live progress, the start mutation and conflict settle counter.
 */
export function useMockExamGeneration(courseId: number) {
  return useCourseJob({
    courseId,
    kind: JOB_KIND.GENERATE_MOCK_EXAM,
    jobsKey: queryKeys.jobs.generateMockExam(courseId),
    isKind: isGenerateJob,
    startJob: (): Promise<Job> =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/courses/{course_id}/mock-exams/generate", {
          params: { path: { course_id: courseId } },
          body: null,
        }),
      ),
    doneKey: queryKeys.mockExams.byCourse(courseId),
  });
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
