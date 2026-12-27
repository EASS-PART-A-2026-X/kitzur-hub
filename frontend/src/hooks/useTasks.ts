/**
 * Task data hooks.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, request } from "../api/client";
import { queryKeys } from "../api/keys";
import { tasksQuery } from "../api/queries";
import type { Task, TaskCreate, TaskStatus, TaskUpdate } from "../api/types";
import { HTTP_METHOD } from "../config/constants";

/**
 * List a course's tasks, earliest deadline first.
 *
 * @param courseId Course id.
 * @param status Only tasks in this status, or null for all.
 * @returns The query for the task list.
 */
export function useTasks(courseId: number, status: TaskStatus | null) {
  return useQuery(tasksQuery(courseId, status));
}

/**
 * Refetch this course's tasks and the course cards (open task counts) after a write.
 *
 * @param courseId Course whose tasks changed.
 * @returns The invalidation function.
 */
export function useInvalidateTasks(courseId: number) {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.tasks.byCourse(courseId) }),
      client.invalidateQueries({ queryKey: queryKeys.courses.all }),
      client.invalidateQueries({ queryKey: queryKeys.lectures.all }),
    ]);
}

/**
 * Create a task in a course.
 *
 * @param courseId Parent course.
 * @returns The mutation; call `mutate(body)`.
 */
export function useCreateTask(courseId: number) {
  const invalidate = useInvalidateTasks(courseId);
  return useMutation({
    mutationFn: (body: TaskCreate): Promise<Task> =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/courses/{course_id}/tasks", { params: { path: { course_id: courseId } }, body }),
      ),
    onSettled: invalidate,
  });
}

/** Variables for useUpdateTask. */
interface TaskUpdateVars {
  taskId: number;
  changes: TaskUpdate;
}

/**
 * Update any task of a course.
 *
 * @param courseId Parent course (for refetching).
 * @param onError Told about every failure and its task. Pass it here and not to `mutate`, which reports only
 *   the latest of several quick calls.
 * @returns The mutation; call `mutate({ taskId, changes })`.
 */
export function useUpdateTask(courseId: number, onError?: (error: Error, taskId: number) => void) {
  const invalidate = useInvalidateTasks(courseId);
  return useMutation({
    mutationFn: ({ taskId, changes }: TaskUpdateVars): Promise<Task> =>
      request(HTTP_METHOD.PATCH, () =>
        api.PATCH("/tasks/{task_id}", { params: { path: { task_id: taskId } }, body: changes }),
      ),
    onError: (error, { taskId }) => onError?.(error, taskId),
    onSettled: invalidate,
  });
}

/**
 * Delete any task of a course.
 *
 * @param courseId Parent course (for refetching).
 * @param onError Told about every failure and its task. Pass it here and not to `mutate`, which reports only
 *   the latest of several quick calls.
 * @returns The mutation; call `mutate(taskId)`.
 */
export function useDeleteTask(courseId: number, onError?: (error: Error, taskId: number) => void) {
  const invalidate = useInvalidateTasks(courseId);
  return useMutation({
    mutationFn: (taskId: number): Promise<void> =>
      request(HTTP_METHOD.DELETE, () =>
        api.DELETE("/tasks/{task_id}", { params: { path: { task_id: taskId } } }),
      ),
    onError: (error, taskId) => onError?.(error, taskId),
    onSettled: invalidate,
  });
}
