/**
 * Pure helpers for the course Desk.
 */

import { TASK_STATUS } from "../api/generated";
import type { Task } from "../api/types";
import { DEADLINE_KIND, DESK_DEADLINES_LIMIT } from "../config/desk";
import { daysUntil } from "./dates";

/** One upcoming deadline row on the course Desk. */
type DeskDeadline =
  | {
      id: string;
      kind: typeof DEADLINE_KIND.TASK;
      title: string;
      date: string;
      sortKey: string;
      days: number;
    }
  | {
      id: string;
      kind: typeof DEADLINE_KIND.EXAM;
      date: string;
      sortKey: string;
      days: number;
    };

/**
 * Collect the next upcoming deadlines for the course Desk: open tasks with a due date
 * (including overdue tasks so they remain visible and marked as overdue) plus the course exam
 * date when set and not already passed, sorted earliest first and capped at DESK_DEADLINES_LIMIT.
 *
 * @param tasks All of a course's tasks.
 * @param examDate The course's exam date ("YYYY-MM-DD"), or null/undefined.
 * @param now Current instant (injectable for tests).
 * @returns Up to three deadlines, earliest first.
 */
export function upcomingDeadlines(
  tasks: Task[],
  examDate: string | null | undefined,
  now: Date = new Date(),
): DeskDeadline[] {
  const items: DeskDeadline[] = tasks
    .filter(
      (task): task is Task & { due_at: string } =>
        task.status !== TASK_STATUS.DONE && task.due_at != null,
    )
    .map((task) => ({
      id: `task-${task.id}`,
      kind: DEADLINE_KIND.TASK,
      title: task.title,
      date: task.due_at,
      sortKey: task.due_at,
      days: daysUntil(task.due_at, now),
    }));

  if (examDate) {
    const examDays = daysUntil(examDate, now);
    if (examDays >= 0) {
      items.push({
        id: "exam",
        kind: DEADLINE_KIND.EXAM,
        date: examDate,
        sortKey: examDate,
        days: examDays,
      });
    }
  }

  // Deadlines are zone-less wall-clock strings, so string order is chronological order.
  return items.sort((a, b) => a.sortKey.localeCompare(b.sortKey)).slice(0, DESK_DEADLINES_LIMIT);
}
