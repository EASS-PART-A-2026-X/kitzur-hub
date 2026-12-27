/**
 * Pure helpers for the Control Center dashboard: weekly missions and cross-course next step.
 */
import { CALENDAR_ITEM_KIND, TASK_STATUS } from "../api/generated";
import type { CalendarItem, Course } from "../api/types";
import {
  HOME_EXAM_WINDOW_DAYS,
  HOME_MISSIONS_LIMIT,
  HOME_NEXT_KIND,
  HOME_WEEK_DAYS,
} from "../config/home";
import { daysUntil } from "./dates";

/** One mission row shown under "This week's missions" on Home. */
interface HomeMission {
  /** Calendar item id. */
  id: string;
  /** Whether the row is a task or an exam. */
  kind: CalendarItem["kind"];
  /** Course owning the mission. */
  courseId: number;
  /** Short course code for the badge. */
  courseCode: string;
  /** Full course name for context. */
  courseName: string;
  /** Task title or exam label. */
  title: string;
  /** Date string ("YYYY-MM-DD"). */
  date: string;
  /** Days from today (negative when overdue). */
  days: number;
  /** Chronological tie-breaker ("YYYY-MM-DDTHH:mm:ss" or "YYYY-MM-DD"). */
  sortKey: string;
}

/** One deterministic recommendation for "What should I do next?" across all courses. */
type HomeNextStep =
  | {
      kind: typeof HOME_NEXT_KIND.OVERDUE | typeof HOME_NEXT_KIND.WEEK_TASK;
      mission: HomeMission;
    }
  | {
      kind: typeof HOME_NEXT_KIND.EXAM;
      mission: HomeMission;
    }
  | {
      kind: typeof HOME_NEXT_KIND.COURSE;
      course: Course;
    };

/**
 * Turn an eligible calendar item into a home mission, or null if it is done or out of window.
 *
 * @param item One calendar item across all courses.
 * @param now Current instant (injectable for tests).
 * @returns A mission row, or null when omitted from this week's missions.
 */
function toMission(item: CalendarItem, now: Date): HomeMission | null {
  const days = daysUntil(item.date, now);
  if (item.kind === CALENDAR_ITEM_KIND.EXAM) {
    if (days < 0 || days > HOME_EXAM_WINDOW_DAYS) return null;
  } else {
    if (item.task_status === TASK_STATUS.DONE) return null;
    if (days > HOME_WEEK_DAYS) return null;
  }
  return {
    id: item.id,
    kind: item.kind,
    courseId: item.course_id,
    courseCode: item.course_code,
    courseName: item.course_name,
    title: item.title,
    date: item.date,
    days,
    sortKey: item.due_at ?? item.date,
  };
}

/**
 * Collect this week's missions across all courses: overdue open tasks (most recently overdue
 * first), open tasks due within 7 days, and upcoming exams within 14 days, capped for scannability.
 *
 * @param items Calendar items for all courses.
 * @param now Current instant (injectable for tests).
 * @returns Ordered missions and the total count before capping.
 */
export function weeklyMissions(
  items: CalendarItem[],
  now: Date = new Date(),
): { items: HomeMission[]; total: number } {
  const overdue: HomeMission[] = [];
  const upcoming: HomeMission[] = [];

  for (const item of items) {
    const mission = toMission(item, now);
    if (!mission) continue;
    if (mission.days < 0) overdue.push(mission);
    else upcoming.push(mission);
  }

  overdue.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
  upcoming.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  const combined = [...overdue, ...upcoming];
  return {
    items: combined.slice(0, HOME_MISSIONS_LIMIT),
    total: combined.length,
  };
}

/**
 * Pick one clear cross-course next action for the Control Center:
 * 1. Most recently overdue open task.
 * 2. Soonest open task due within this week.
 * 3. Soonest upcoming exam within two weeks.
 * 4. The last opened course (or first course) to jump straight back in.
 *
 * @param courses Every course in the workspace.
 * @param items All calendar items (empty while loading).
 * @param lastCourseId Remembered course id from local memory, if any.
 * @param now Current instant (injectable for tests).
 * @returns The recommended next step, or null if there are no courses.
 */
export function pickHomeNextStep(
  courses: Course[],
  items: CalendarItem[],
  lastCourseId: number | null,
  now: Date = new Date(),
): HomeNextStep | null {
  if (courses.length === 0) return null;

  const { items: missions } = weeklyMissions(items, now);
  const overdueTask = missions.find(
    (mission) => mission.kind === CALENDAR_ITEM_KIND.TASK && mission.days < 0,
  );
  if (overdueTask) {
    return { kind: HOME_NEXT_KIND.OVERDUE, mission: overdueTask };
  }

  const weekTask = missions.find(
    (mission) => mission.kind === CALENDAR_ITEM_KIND.TASK && mission.days >= 0,
  );
  if (weekTask) {
    return { kind: HOME_NEXT_KIND.WEEK_TASK, mission: weekTask };
  }

  const upcomingExam = missions.find((mission) => mission.kind === CALENDAR_ITEM_KIND.EXAM);
  if (upcomingExam) {
    return { kind: HOME_NEXT_KIND.EXAM, mission: upcomingExam };
  }

  const preferred = courses.find((course) => course.id === lastCourseId) ?? courses[0];
  return { kind: HOME_NEXT_KIND.COURSE, course: preferred };
}
