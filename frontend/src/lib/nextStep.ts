/**
 * The one next step the course Desk suggests.
 */

import { TASK_STATUS } from "../api/generated";
import type { CourseRadar, ExamTemplateState, Lecture, MockExamSummary, Task } from "../api/types";
import { DEADLINE_SOON_DAYS, NEXT_STEP_KIND } from "../config/constants";
import { EXAM_PREP_DAYS, TASK_IMMINENT_DAYS } from "../config/desk";
import { daysUntil } from "./dates";

/** What the student should do next. */
export type NextStep =
  | { kind: typeof NEXT_STEP_KIND.TASK; task: Task & { due_at: string } }
  | { kind: typeof NEXT_STEP_KIND.LECTURE; lecture: Lecture; examHintCount?: number }
  | { kind: typeof NEXT_STEP_KIND.MOCK_EXAM }
  | { kind: typeof NEXT_STEP_KIND.CONFIRM_TEMPLATE }
  | { kind: typeof NEXT_STEP_KIND.ADD_LECTURE }
  | { kind: typeof NEXT_STEP_KIND.PRACTICE; examWeek?: true };

/** Optional course context that refines the next step once loaded. */
interface NextStepContext {
  /** Course exam date ("YYYY-MM-DD"), when set. */
  examDate?: string | null;
  /** Exam template state, when loaded. */
  examState?: ExamTemplateState;
  /** Course-wide exam radar, when loaded. */
  radar?: CourseRadar;
  /** Course mock exams, when loaded. */
  mockExams?: MockExamSummary[];
  /** What is still loading, so the rule can tell "none" from "not known yet". */
  pending?: PendingContext;
}

/** Which parts of the exam context are still on their first load. */
export interface PendingContext {
  examState: boolean;
  radar: boolean;
  mockExams: boolean;
}

/**
 * Earliest open task due between today and `maxDays` ahead (inclusive). Overdue tasks are
 * excluded: they stay visible in the deadlines list instead of holding the first spot.
 *
 * @param tasks All course tasks.
 * @param maxDays Inclusive upper bound in Israel calendar days.
 * @param now Current instant.
 * @returns The earliest qualifying task, or null.
 */
function earliestUpcomingTask(
  tasks: Task[],
  maxDays: number,
  now: Date,
): (Task & { due_at: string }) | null {
  const matching = tasks
    .filter((task): task is Task & { due_at: string } => {
      if (task.status === TASK_STATUS.DONE || task.due_at == null) return false;
      const days = daysUntil(task.due_at, now);
      return days >= 0 && days <= maxDays;
    })
    .sort((a, b) => a.due_at.localeCompare(b.due_at));
  return matching[0] ?? null;
}

/**
 * Newest lecture by held_on (undated last), then by upload time.
 *
 * @param lectures Candidate lectures.
 * @returns The newest lecture, or null when empty.
 */
function newestLecture(lectures: Lecture[]): Lecture | null {
  if (lectures.length === 0) return null;
  const sorted = [...lectures].sort(
    (a, b) =>
      (b.held_on ?? "").localeCompare(a.held_on ?? "") || b.created_at.localeCompare(a.created_at),
  );
  return sorted[0] ?? null;
}

/**
 * Count radar exam hints per lecture id.
 *
 * @param radar Course radar response, if loaded.
 * @returns Map from lecture id to its exam-hint count.
 */
function countHintsByLecture(radar?: CourseRadar): Map<number, number> {
  const counts = new Map<number, number>();
  for (const hit of radar?.hits ?? []) {
    counts.set(hit.lecture_id, (counts.get(hit.lecture_id) ?? 0) + 1);
  }
  return counts;
}

/**
 * Whether the course exam is 0 to EXAM_PREP_DAYS days away in Israel calendar time.
 *
 * @param examDate Exam date ("YYYY-MM-DD"), or null/undefined.
 * @param now Current instant.
 * @returns True during exam week.
 */
function isExamWeek(examDate: string | null | undefined, now: Date): boolean {
  if (!examDate) return false;
  const days = daysUntil(examDate, now);
  return days >= 0 && days <= EXAM_PREP_DAYS;
}

/**
 * Whether the student submitted at least one mock exam.
 *
 * @param mockExams The course's mock exams.
 * @returns True once an attempt was submitted.
 */
function hasSubmittedMockExam(mockExams: MockExamSummary[]): boolean {
  // best_capped_points is only populated once an attempt is submitted; in-progress attempts stay null.
  return mockExams.some((exam) => exam.best_capped_points != null);
}

/**
 * Pick the next step during exam week (0 to 7 days before the exam):
 * a task due today or tomorrow, else the newest unopened analyzed lecture with exam hints,
 * else a mock exam when the template is confirmed and none was submitted, else add a first
 * lecture when the course has none, else general practice.
 *
 * Developer note: weakest-topic practice is skipped because no course-level endpoint returns
 * per-topic scores and practice sessions do not filter by topic. A step waits only for the data
 * that could still replace it, and data that failed to load is skipped.
 *
 * @param tasks The course's tasks.
 * @param lectures The course's lectures.
 * @param opened Ids of lectures opened on this device.
 * @param now Current instant.
 * @param context Loaded course context.
 * @returns The suggested step, or null while it still depends on data that is loading.
 */
function pickExamWeekStep(
  tasks: Task[],
  lectures: Lecture[],
  opened: ReadonlySet<number>,
  now: Date,
  context: NextStepContext,
): NextStep | null {
  const imminent = earliestUpcomingTask(tasks, TASK_IMMINENT_DAYS, now);
  if (imminent) return { kind: NEXT_STEP_KIND.TASK, task: imminent };

  if (context.pending?.radar) return null;
  const hints = countHintsByLecture(context.radar);
  const hinted = newestLecture(
    lectures.filter((lecture) => !opened.has(lecture.id) && hints.has(lecture.id)),
  );
  if (hinted) {
    return {
      kind: NEXT_STEP_KIND.LECTURE,
      lecture: hinted,
      examHintCount: hints.get(hinted.id),
    };
  }

  if (context.pending?.examState || context.pending?.mockExams) return null;
  if (
    context.examState?.template?.confirmed &&
    context.mockExams &&
    !hasSubmittedMockExam(context.mockExams)
  ) {
    return { kind: NEXT_STEP_KIND.MOCK_EXAM };
  }

  if (lectures.length === 0) return { kind: NEXT_STEP_KIND.ADD_LECTURE };
  return { kind: NEXT_STEP_KIND.PRACTICE, examWeek: true };
}

/**
 * Pick the next step for the course Desk.
 *
 * Developer note: "within N days" counts Israel calendar days with `daysUntil`, the same
 * rule `DaysLeftBadge` colours by, so the Desk and the badge never disagree. Deadlines are
 * zone-less wall-clock strings, so comparing them as strings orders them correctly.
 *
 * @param tasks The course's tasks.
 * @param lectures The course's lectures.
 * @param opened Ids of lectures opened on this device.
 * @param now Current instant (injectable for tests).
 * @param context Exam date, template state, radar and mock exams when loaded.
 * @returns The suggested step, or null while it still depends on data that is loading.
 */
export function pickNextStep(
  tasks: Task[],
  lectures: Lecture[],
  opened: ReadonlySet<number>,
  now: Date,
  context: NextStepContext = {},
): NextStep | null {
  if (isExamWeek(context.examDate, now)) {
    return pickExamWeekStep(tasks, lectures, opened, now, context);
  }

  const urgent = earliestUpcomingTask(tasks, DEADLINE_SOON_DAYS, now);
  if (urgent) return { kind: NEXT_STEP_KIND.TASK, task: urgent };

  const unopened = newestLecture(lectures.filter((lecture) => !opened.has(lecture.id)));
  if (unopened) return { kind: NEXT_STEP_KIND.LECTURE, lecture: unopened };

  const { examState, mockExams, pending } = context;
  if (examState?.template?.confirmed) {
    if (pending?.mockExams) return null;
    if (mockExams && !hasSubmittedMockExam(mockExams)) return { kind: NEXT_STEP_KIND.MOCK_EXAM };
  } else if (examState && (examState.template != null || examState.past_exam_count > 0)) {
    return { kind: NEXT_STEP_KIND.CONFIRM_TEMPLATE };
  }
  if (lectures.length === 0) return { kind: NEXT_STEP_KIND.ADD_LECTURE };
  return { kind: NEXT_STEP_KIND.PRACTICE };
}
