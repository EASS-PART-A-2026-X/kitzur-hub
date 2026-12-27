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
 * Combine pre-sorted overdue (most recently overdue first) and upcoming (soonest first) items into
 * at most `limit` slots: at most one overdue item leads so old overdue work never crowds out real
 * upcoming deadlines, followed by upcoming items, then any extra overdue items if slots remain.
 *
 * @param overdue Overdue items sorted most-recently-overdue first.
 * @param upcoming Upcoming items sorted earliest first.
 * @param limit Maximum number of items to return.
 * @returns Up to `limit` items in display order.
 */
export function capWithLeadOverdue<T>(overdue: T[], upcoming: T[], limit: number): T[] {
  const leadOverdue = overdue.slice(0, 1);
  const nextUpcoming = upcoming.slice(0, limit - leadOverdue.length);
  const freeSlots = limit - leadOverdue.length - nextUpcoming.length;
  const extraOverdue = overdue.slice(leadOverdue.length, leadOverdue.length + freeSlots);
  return [...leadOverdue, ...nextUpcoming, ...extraOverdue];
}

/**
 * Collect up to DESK_DEADLINES_LIMIT deadlines for the course Desk: at most one overdue task
 * (the most recently overdue) first so old overdue tasks never crowd out real deadlines, then
 * upcoming open tasks and the upcoming exam date earliest first, then any further overdue tasks
 * if slots remain.
 *
 * @param tasks All of a course's tasks.
 * @param examDate The course's exam date ("YYYY-MM-DD"), or null/undefined.
 * @param now Current instant (injectable for tests).
 * @returns Up to three deadlines in display order.
 */
export function upcomingDeadlines(
  tasks: Task[],
  examDate: string | null | undefined,
  now: Date = new Date(),
): DeskDeadline[] {
  const overdue: DeskDeadline[] = [];
  const upcoming: DeskDeadline[] = [];

  for (const task of tasks) {
    if (task.status === TASK_STATUS.DONE || task.due_at == null) continue;
    const days = daysUntil(task.due_at, now);
    const entry: DeskDeadline = {
      id: `task-${task.id}`,
      kind: DEADLINE_KIND.TASK,
      title: task.title,
      date: task.due_at,
      sortKey: task.due_at,
      days,
    };
    if (days < 0) overdue.push(entry);
    else upcoming.push(entry);
  }

  if (examDate) {
    const examDays = daysUntil(examDate, now);
    if (examDays >= 0) {
      upcoming.push({
        id: "exam",
        kind: DEADLINE_KIND.EXAM,
        date: examDate,
        sortKey: examDate,
        days: examDays,
      });
    }
  }

  // Deadlines are zone-less wall-clock strings, so string order is chronological order.
  overdue.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
  upcoming.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  return capWithLeadOverdue(overdue, upcoming, DESK_DEADLINES_LIMIT);
}
