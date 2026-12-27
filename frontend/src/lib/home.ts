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
export interface HomeMission {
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
  /** The deadline as written: with its time for a task, a plain date for an exam. */
  due: string;
  /** Days from today (negative when overdue). */
  days: number;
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
 * Turn a calendar item into a home mission.
 *
 * @param item One calendar item across all courses.
 * @param now Current instant (injectable for tests).
 * @returns The mission, or null for finished tasks and past exams.
 */
function toMission(item: CalendarItem, now: Date): HomeMission | null {
  const days = daysUntil(item.date, now);
  const finished =
    item.kind === CALENDAR_ITEM_KIND.EXAM ? days < 0 : item.task_status === TASK_STATUS.DONE;
  if (finished) return null;
  return {
    id: item.id,
    kind: item.kind,
    courseId: item.course_id,
    courseCode: item.course_code,
    courseName: item.course_name,
    title: item.title,
    due: item.due_at ?? item.date,
    days,
  };
}

/**
 * Whether a mission is close enough for the weekly list. Overdue tasks always are.
 *
 * @param mission One open mission.
 * @returns True inside its kind's window.
 */
function isInWindow({ kind, days }: HomeMission): boolean {
  return days <= (kind === CALENDAR_ITEM_KIND.EXAM ? HOME_EXAM_WINDOW_DAYS : HOME_WEEK_DAYS);
}

/**
 * Collect this week's missions across all courses: overdue open tasks (most recently overdue
 * first), open tasks due within 7 days, and upcoming exams within 14 days, capped for scannability.
 *
 * Developer note: `next` keeps the nearest deadline on screen when the list would hide it, because
 * the week is clear, only overdue work is listed, or the cap cut it off. Items due on the same day
 * come together, so one of two submissions is never left out.
 *
 * @param items Calendar items for all courses.
 * @param now Current instant (injectable for tests).
 * @returns Ordered missions, how many more the cap hid, and the nearest deadlines not listed.
 */
export function weeklyMissions(
  items: CalendarItem[],
  now: Date = new Date(),
): { items: HomeMission[]; hidden: number; next: HomeMission[] } {
  const overdue: HomeMission[] = [];
  const upcoming: HomeMission[] = [];

  for (const item of items) {
    const mission = toMission(item, now);
    if (!mission) continue;
    if (mission.days < 0) overdue.push(mission);
    else upcoming.push(mission);
  }

  overdue.sort((a, b) => b.due.localeCompare(a.due));
  upcoming.sort((a, b) => a.due.localeCompare(b.due));

  const inWindow = [...overdue, ...upcoming.filter(isInWindow)];
  const listed = inWindow.slice(0, HOME_MISSIONS_LIMIT);
  const nearest = upcoming.filter((mission) => mission.days === upcoming[0].days);
  const next = nearest.some((mission) => listed.includes(mission)) ? [] : nearest;
  return {
    items: listed,
    hidden: inWindow.filter((mission) => !listed.includes(mission) && !next.includes(mission))
      .length,
    next,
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
