/**
 * Pure helpers of the Tasks page: which list a task is in and which rows are its neighbours.
 */
import { TASK_STATUS } from "../api/generated";
import type { Task, TaskStatus } from "../api/types";

/** The filter value that shows every task. */
export const ALL_TASKS = "all";

/** What the status filter can be set to. */
export type TaskFilter = TaskStatus | typeof ALL_TASKS;

/**
 * @param taskId Task id.
 * @returns The DOM id of the task's checkbox, so focus can be moved to it.
 */
export function taskCheckId(taskId: number): string {
  return `task-check-${taskId}`;
}

/**
 * Whether a status change takes a task out of the list it is shown in.
 *
 * Developer note: with no filter, finished tasks are a list of their own below the open ones.
 *
 * @param from Status before the change.
 * @param to Status after the change.
 * @param filter The active filter.
 * @returns True when the row leaves its list.
 */
export function leavesList(from: TaskStatus, to: TaskStatus, filter: TaskFilter): boolean {
  if (filter !== ALL_TASKS) return to !== filter;
  return (from === TASK_STATUS.DONE) !== (to === TASK_STATUS.DONE);
}

/**
 * The other tasks of a task's list, in the order focus should try them.
 *
 * @param tasks Every task on the page, in display order.
 * @param task The task that is leaving.
 * @param filter The active filter.
 * @returns Ids of the rows after it, then of the rows before it from the nearest up.
 */
export function neighbourIds(tasks: readonly Task[], task: Task, filter: TaskFilter): number[] {
  const list = tasks.filter(
    (other) => other.id === task.id || !leavesList(task.status, other.status, filter),
  );
  const at = list.findIndex((other) => other.id === task.id);
  return [...list.slice(at + 1), ...list.slice(0, Math.max(at, 0)).reverse()].map(({ id }) => id);
}
