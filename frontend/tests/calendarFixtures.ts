/**
 * Calendar items for the calendar, rail and Control Center tests.
 */
import { CALENDAR_ITEM_KIND, TASK_KIND, TASK_STATUS } from "../src/api/generated";
import type { CalendarItem } from "../src/api/types";

/** A task due on 2026-12-30 at 23:59 in course 1. */
export const TASK_ITEM: CalendarItem = {
  id: "task-10",
  kind: CALENDAR_ITEM_KIND.TASK,
  course_id: 1,
  course_name: "Engineering of Advanced Software Solutions",
  course_code: "EASS",
  title: "EX1: Backend",
  date: "2026-12-30",
  due_at: "2026-12-30T23:59:00",
  task_id: 10,
  task_kind: TASK_KIND.HW,
  task_status: TASK_STATUS.TODO,
  weight_pct: 20,
};

/** An open task already past its day (2026-12-08). */
export const OVERDUE_ITEM: CalendarItem = {
  ...TASK_ITEM,
  id: "task-11",
  title: "Late report",
  date: "2026-12-08",
  due_at: "2026-12-08T12:00:00",
  task_id: 11,
  weight_pct: null,
};

/** Course 2's exam on 2027-01-15. */
export const EXAM_ITEM: CalendarItem = {
  id: "exam-2",
  kind: CALENDAR_ITEM_KIND.EXAM,
  course_id: 2,
  course_name: "אלגוריתמים 1",
  course_code: "ALG1",
  title: "אלגוריתמים 1",
  date: "2027-01-15",
};
