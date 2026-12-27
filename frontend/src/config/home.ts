/**
 * Constants for the Control Center home dashboard ("what next" and weekly missions).
 */

/** Days ahead counted as "this week" for open task missions on Home. */
export const HOME_WEEK_DAYS = 7;

/** Days ahead for upcoming course exams to appear in the weekly missions summary. */
export const HOME_EXAM_WINDOW_DAYS = 14;

/** Maximum age (in days past due) for an overdue task to be suggested as Home's next step. */
export const HOME_RECENT_OVERDUE_DAYS = 7;

/** Maximum rows shown in the "this week's missions" list before keeping the board scannable. */
export const HOME_MISSIONS_LIMIT = 6;

/** Discriminator for the home "what should I do next?" recommendation. */
export const HOME_NEXT_KIND = {
  OVERDUE: "overdue",
  WEEK_TASK: "week_task",
  EXAM: "exam",
  COURSE: "course",
} as const;
