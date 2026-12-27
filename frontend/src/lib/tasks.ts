/**
 * Pure helpers of the Tasks page: which section a task is in and which rows are its neighbours.
 */
import { TASK_STATUS } from "../api/generated";
import type { Task, TaskStatus } from "../api/types";

/** What a task's card or finished row takes. */
export interface TaskItemProps {
  task: Task;
  /** Disables the status buttons while a change is being saved. */
  busy: boolean;
  onStatusChange: (status: TaskStatus) => void;
  /** Mark done, or reopen. */
  onToggleDone: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/**
 * @param taskId Task id.
 * @returns The DOM id of the task's finish or reopen button, so focus can be moved to it.
 */
export function taskActionId(taskId: number): string {
  return `task-action-${taskId}`;
}

/**
 * One section's tasks in display order.
 *
 * @param tasks Every task of the course, earliest deadline first and undated ones last.
 * @param status The section.
 * @returns Its tasks; finished ones run backwards, so the latest work shows first.
 */
export function tasksInSection(tasks: readonly Task[], status: TaskStatus): Task[] {
  const section = tasks.filter((task) => task.status === status);
  return status === TASK_STATUS.DONE ? section.reverse() : section;
}

/**
 * The other tasks of a task's section, in the order focus should try them.
 *
 * @param tasks Every task of the course.
 * @param task The task that is leaving.
 * @returns Ids of the rows after it, then of the rows before it from the nearest up.
 */
export function neighbourIds(tasks: readonly Task[], task: Task): number[] {
  const list = tasksInSection(tasks, task.status);
  const at = list.findIndex((other) => other.id === task.id);
  return [...list.slice(at + 1), ...list.slice(0, Math.max(at, 0)).reverse()].map(({ id }) => id);
}
