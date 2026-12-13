/**
 * Pure helpers for the course Desk.
 */

import { TASK_STATUS } from "../api/generated";
import type { Task } from "../api/types";

/**
 * Open tasks, earliest deadline first, undated last.
 *
 * @param tasks All of a course's tasks.
 * @returns The open ones, sorted.
 */
export function openByDueDate(tasks: Task[]): Task[] {
  // Deadlines are zone-less wall-clock strings, so string order is time order.
  return tasks
    .filter((task) => task.status !== TASK_STATUS.DONE)
    .sort((a, b) => {
      if (a.due_at == null && b.due_at == null) return 0;
      if (a.due_at == null || b.due_at == null) return a.due_at == null ? 1 : -1;
      return a.due_at.localeCompare(b.due_at);
    });
}
