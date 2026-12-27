/**
 * Pure helpers for the Control Center dashboard: weekly missions and cross-course next step.
 */
import { CALENDAR_ITEM_KIND, TASK_STATUS } from "../api/generated";
import type { CalendarItem, Course } from "../api/types";
import { EXAM_PREP_DAYS, TASK_IMMINENT_DAYS } from "../config/desk";
import {
  HOME_EXAM_WINDOW_DAYS,
  HOME_MISSIONS_LIMIT,
  HOME_NEXT_KIND,
  HOME_RECENT_OVERDUE_DAYS,
  HOME_WEEK_DAYS,
} from "../config/home";
import { daysUntil } from "./dates";
import { capWithLeadOverdue } from "./desk";

/** One mission row shown under "This week's missions" on Home. */
export interface HomeMission {
  /** Calendar item id. */
  id: string;
  /** Whether the row is a task or an exam. */
  kind: CalendarItem["kind"];
  /** Course owning the mission. */
  courseId: number;
  /** Full course name for context. */
  courseName: string;
  /** Course code, the short tag its course card shows too. */
  courseCode: string;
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
      /** True when the course came from local storage rather than falling back to the first one. */
      remembered: boolean;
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
    courseName: item.course_name,
    courseCode: item.course_code,
    title: item.title,
    due: item.due_at ?? item.date,
    days,
  };
}

/**
 * Partition open calendar items into sorted overdue (most recently overdue first) and sorted
 * upcoming (earliest first) missions.
 *
 * @param items Calendar items for all courses.
 * @param now Current instant.
 * @returns Sorted overdue and upcoming missions.
 */
function partitionMissions(
  items: CalendarItem[],
  now: Date,
): { overdue: HomeMission[]; upcoming: HomeMission[] } {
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
  return { overdue, upcoming };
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
 * Collect this week's missions across all courses: at most one overdue open task first (most
 * recently overdue), then open tasks due within 7 days and upcoming exams within 14 days, then
 * extra overdue tasks if slots remain, capped for scannability.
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
  const { overdue, upcoming } = partitionMissions(items, now);
  const upcomingInWindow = upcoming.filter(isInWindow);
  const inWindowCount = overdue.length + upcomingInWindow.length;
  const listed = capWithLeadOverdue(overdue, upcomingInWindow, HOME_MISSIONS_LIMIT);
  const nearest =
    upcoming.length > 0 ? upcoming.filter((mission) => mission.days === upcoming[0].days) : [];
  const next = nearest.some((mission) => listed.includes(mission)) ? [] : nearest;
  const nextInWindowCount = next.filter(isInWindow).length;
  return {
    items: listed,
    hidden: Math.max(0, inWindowCount - listed.length - nextInWindowCount),
    next,
  };
}

/**
 * Pick one clear cross-course next action for the Control Center, aligned with the Desk's
 * philosophy (an abandoned old overdue task never blocks real upcoming work):
 * 1. Open task due today or tomorrow (0 to TASK_IMMINENT_DAYS).
 * 2. Upcoming exam within EXAM_PREP_DAYS (0 to 7 days).
 * 3. Other open task due within HOME_WEEK_DAYS (2 to 7 days).
 * 4. Later upcoming exam within HOME_EXAM_WINDOW_DAYS (8 to 14 days).
 * 5. Most recently overdue open task within HOME_RECENT_OVERDUE_DAYS (1 to 7 days past due).
 * 6. The last opened course (or first course) to jump straight back in.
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

  const { overdue, upcoming } = partitionMissions(items, now);

  const imminentTask = upcoming.find(
    (mission) => mission.kind === CALENDAR_ITEM_KIND.TASK && mission.days <= TASK_IMMINENT_DAYS,
  );
  if (imminentTask) {
    return { kind: HOME_NEXT_KIND.WEEK_TASK, mission: imminentTask };
  }

  const prepExam = upcoming.find(
    (mission) => mission.kind === CALENDAR_ITEM_KIND.EXAM && mission.days <= EXAM_PREP_DAYS,
  );
  if (prepExam) {
    return { kind: HOME_NEXT_KIND.EXAM, mission: prepExam };
  }

  const weekTask = upcoming.find(
    (mission) => mission.kind === CALENDAR_ITEM_KIND.TASK && mission.days <= HOME_WEEK_DAYS,
  );
  if (weekTask) {
    return { kind: HOME_NEXT_KIND.WEEK_TASK, mission: weekTask };
  }

  const windowExam = upcoming.find(
    (mission) => mission.kind === CALENDAR_ITEM_KIND.EXAM && mission.days <= HOME_EXAM_WINDOW_DAYS,
  );
  if (windowExam) {
    return { kind: HOME_NEXT_KIND.EXAM, mission: windowExam };
  }

  const recentOverdue = overdue.find(
    (mission) =>
      mission.kind === CALENDAR_ITEM_KIND.TASK && mission.days >= -HOME_RECENT_OVERDUE_DAYS,
  );
  if (recentOverdue) {
    return { kind: HOME_NEXT_KIND.OVERDUE, mission: recentOverdue };
  }

  const rememberedCourse = courses.find((course) => course.id === lastCourseId);
  if (rememberedCourse) {
    return { kind: HOME_NEXT_KIND.COURSE, course: rememberedCourse, remembered: true };
  }
  return { kind: HOME_NEXT_KIND.COURSE, course: courses[0], remembered: false };
}
