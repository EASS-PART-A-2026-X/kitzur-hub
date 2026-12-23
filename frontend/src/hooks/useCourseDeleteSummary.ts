/**
 * Load the counts of everything inside a course before confirming permanent deletion.
 */
import { useQuery } from "@tanstack/react-query";
import { api, request } from "../api/client";
import { queryKeys } from "../api/keys";
import type { Lecture, Material, MockExamSummary, PracticeSummary, Task } from "../api/types";
import { HTTP_METHOD, LIST_PAGE_SIZE } from "../config/constants";

/** Real counts per course resource, or undefined when not yet known or unavailable. */
export interface CourseDeleteCounts {
  lectures: number | undefined;
  materials: number | undefined;
  tasks: number | undefined;
  questions: number | undefined;
  mockExams: number | undefined;
}

/**
 * Query each course resource using the app's existing endpoints and cache keys, only while the
 * delete dialog is open. Already-cached queries (lectures, tasks, mock exams on the Desk) resolve
 * immediately without waiting on the network.
 *
 * @param courseId Course about to be deleted.
 * @param enabled Fetch only while the delete dialog is open.
 * @returns Real counts where available, or undefined for kinds whose count is unavailable.
 */
export function useCourseDeleteSummary(courseId: number, enabled: boolean): CourseDeleteCounts {
  const lectures = useQuery({
    queryKey: queryKeys.lectures.byCourse(courseId),
    enabled,
    queryFn: (): Promise<Lecture[]> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/lectures", {
          params: { path: { course_id: courseId }, query: { limit: LIST_PAGE_SIZE } },
        }),
      ),
  });

  const materials = useQuery({
    queryKey: queryKeys.materials.byCourse(courseId),
    enabled,
    queryFn: (): Promise<Material[]> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/materials", {
          params: { path: { course_id: courseId }, query: { limit: LIST_PAGE_SIZE } },
        }),
      ),
  });

  const tasks = useQuery({
    queryKey: queryKeys.tasks.list(courseId, null),
    enabled,
    queryFn: (): Promise<Task[]> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/tasks", {
          params: { path: { course_id: courseId }, query: { limit: LIST_PAGE_SIZE } },
        }),
      ),
  });

  const practice = useQuery({
    queryKey: queryKeys.practice.summary(courseId),
    enabled,
    queryFn: (): Promise<PracticeSummary> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/practice/summary", {
          params: { path: { course_id: courseId } },
        }),
      ),
  });

  const mockExams = useQuery({
    queryKey: queryKeys.mockExams.byCourse(courseId),
    enabled,
    queryFn: (): Promise<MockExamSummary[]> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/mock-exams", {
          params: { path: { course_id: courseId } },
        }),
      ),
  });

  return {
    lectures: lectures.data?.length,
    materials: materials.data?.length,
    tasks: tasks.data?.length,
    questions: practice.data?.questions,
    mockExams: mockExams.data?.length,
  };
}
