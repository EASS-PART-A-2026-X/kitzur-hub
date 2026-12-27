/**
 * Query definitions (key and fetcher together) of a course's lists, for every hook that reads
 * them: one cache key can never hold two different answers.
 */
import { queryOptions } from "@tanstack/react-query";
import { HTTP_METHOD, LIST_PAGE_SIZE } from "../config/constants";
import { api, request } from "./client";
import { fetchAllPages } from "./fetchAllPages";
import { queryKeys } from "./keys";
import type {
  Course,
  Lecture,
  LectureAnalysis,
  Material,
  MockExamSummary,
  PracticeSummary,
  Task,
  TaskStatus,
} from "./types";

/**
 * Every course.
 *
 * @returns The query definition.
 */
export function coursesQuery() {
  return queryOptions({
    queryKey: queryKeys.courses.list(),
    queryFn: (): Promise<Course[]> =>
      fetchAllPages((offset) =>
        request(HTTP_METHOD.GET, () =>
          api.GET("/courses", { params: { query: { limit: LIST_PAGE_SIZE, offset } } }),
        ),
      ),
  });
}

/**
 * A course's lectures by date.
 *
 * @param courseId Course id.
 * @returns The query definition.
 */
export function lecturesQuery(courseId: number) {
  return queryOptions({
    queryKey: queryKeys.lectures.byCourse(courseId),
    queryFn: (): Promise<Lecture[]> =>
      fetchAllPages((offset) =>
        request(HTTP_METHOD.GET, () =>
          api.GET("/courses/{course_id}/lectures", {
            params: { path: { course_id: courseId }, query: { limit: LIST_PAGE_SIZE, offset } },
          }),
        ),
      ),
  });
}

/**
 * A course's materials, newest first.
 *
 * @param courseId Course id.
 * @returns The query definition.
 */
export function materialsQuery(courseId: number) {
  return queryOptions({
    queryKey: queryKeys.materials.byCourse(courseId),
    queryFn: (): Promise<Material[]> =>
      fetchAllPages((offset) =>
        request(HTTP_METHOD.GET, () =>
          api.GET("/courses/{course_id}/materials", {
            params: { path: { course_id: courseId }, query: { limit: LIST_PAGE_SIZE, offset } },
          }),
        ),
      ),
  });
}

/**
 * A course's tasks, earliest deadline first.
 *
 * @param courseId Course id.
 * @param status Only tasks in this status, or null for all.
 * @returns The query definition.
 */
export function tasksQuery(courseId: number, status: TaskStatus | null) {
  return queryOptions({
    queryKey: queryKeys.tasks.list(courseId, status),
    queryFn: (): Promise<Task[]> =>
      fetchAllPages((offset) =>
        request(HTTP_METHOD.GET, () =>
          api.GET("/courses/{course_id}/tasks", {
            params: {
              path: { course_id: courseId },
              query: { limit: LIST_PAGE_SIZE, offset, ...(status ? { status } : {}) },
            },
          }),
        ),
      ),
  });
}

/**
 * Practice totals of a course.
 *
 * @param courseId Course id.
 * @returns The query definition.
 */
export function practiceSummaryQuery(courseId: number) {
  return queryOptions({
    queryKey: queryKeys.practice.summary(courseId),
    queryFn: (): Promise<PracticeSummary> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/practice/summary", {
          params: { path: { course_id: courseId } },
        }),
      ),
  });
}

/**
 * Practice totals of one lecture's questions.
 *
 * @param courseId The lecture's course.
 * @param lectureId The lecture.
 * @returns The query options.
 */
export function lecturePracticeSummaryQuery(courseId: number, lectureId: number) {
  return queryOptions({
    queryKey: queryKeys.practice.lectureSummary(courseId, lectureId),
    queryFn: (): Promise<PracticeSummary> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/practice/summary", {
          params: { path: { course_id: courseId }, query: { lecture_id: lectureId } },
        }),
      ),
  });
}

/**
 * A lecture's saved summary, exam hints and found tasks.
 *
 * @param lectureId The lecture.
 * @returns The query options.
 */
export function lectureAnalysisQuery(lectureId: number) {
  return queryOptions({
    queryKey: queryKeys.lectures.analysis(lectureId),
    queryFn: (): Promise<LectureAnalysis> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/lectures/{lecture_id}/analysis", {
          params: { path: { lecture_id: lectureId } },
        }),
      ),
  });
}

/**
 * A course's mock exams, newest first, with their attempt history in numbers.
 *
 * @param courseId Course id.
 * @returns The query definition.
 */
export function mockExamsQuery(courseId: number) {
  return queryOptions({
    queryKey: queryKeys.mockExams.byCourse(courseId),
    queryFn: (): Promise<MockExamSummary[]> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/mock-exams", { params: { path: { course_id: courseId } } }),
      ),
  });
}
