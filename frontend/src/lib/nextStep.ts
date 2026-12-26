/**
 * The one next step the course Desk suggests.
 */

import { TASK_STATUS } from "../api/generated";
import type { ExamTemplateState, Lecture, Task } from "../api/types";
import { DEADLINE_SOON_DAYS, NEXT_STEP_KIND } from "../config/constants";
import { daysUntil } from "./dates";

/** What the student should do next. */
export type NextStep =
  | { kind: typeof NEXT_STEP_KIND.TASK; task: Task & { due_at: string } }
  | { kind: typeof NEXT_STEP_KIND.LECTURE; lecture: Lecture }
  | { kind: typeof NEXT_STEP_KIND.MOCK_EXAM }
  | { kind: typeof NEXT_STEP_KIND.CONFIRM_TEMPLATE }
  | { kind: typeof NEXT_STEP_KIND.ADD_LECTURE }
  | { kind: typeof NEXT_STEP_KIND.PRACTICE };

/**
 * Pick the next step: an open task due within DEADLINE_SOON_DAYS (overdue included,
 * earliest first), else the newest unopened lecture, else the exams section when a template
 * is confirmed (mock exams) or can be confirmed (a draft or a past exam), else a first lecture
 * when the course has none (there is nothing to practice yet), else practice.
 *
 * Developer note: "within N days" counts Israel calendar days with `daysUntil`, the same
 * rule `DaysLeftBadge` colours by, so the Desk and the badge never disagree. Deadlines are
 * zone-less wall-clock strings, so comparing them as strings orders them correctly.
 *
 * @param tasks The course's tasks.
 * @param lectures The course's lectures.
 * @param opened Ids of lectures opened on this device.
 * @param now Current instant (injectable for tests).
 * @param examState The course's exam template state, when it has loaded.
 * @returns The suggested step.
 */
export function pickNextStep(
  tasks: Task[],
  lectures: Lecture[],
  opened: ReadonlySet<number>,
  now: Date,
  examState?: ExamTemplateState,
): NextStep {
  const urgent = tasks
    .filter(
      (task): task is Task & { due_at: string } =>
        task.status !== TASK_STATUS.DONE &&
        task.due_at != null &&
        daysUntil(task.due_at, now) <= DEADLINE_SOON_DAYS,
    )
    .sort((a, b) => a.due_at.localeCompare(b.due_at));
  if (urgent.length > 0) return { kind: NEXT_STEP_KIND.TASK, task: urgent[0] };

  // Newest by held_on (undated last), then by upload time.
  const unopened = lectures
    .filter((lecture) => !opened.has(lecture.id))
    .sort(
      (a, b) =>
        (b.held_on ?? "").localeCompare(a.held_on ?? "") ||
        b.created_at.localeCompare(a.created_at),
    );
  if (unopened.length > 0) return { kind: NEXT_STEP_KIND.LECTURE, lecture: unopened[0] };

  if (examState?.template?.confirmed) return { kind: NEXT_STEP_KIND.MOCK_EXAM };
  if (examState && (examState.template != null || examState.past_exam_count > 0)) {
    return { kind: NEXT_STEP_KIND.CONFIRM_TEMPLATE };
  }
  if (lectures.length === 0) return { kind: NEXT_STEP_KIND.ADD_LECTURE };
  return { kind: NEXT_STEP_KIND.PRACTICE };
}
