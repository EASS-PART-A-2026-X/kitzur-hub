/**
 * One card of the day agenda: a task deadline or a course exam, linking to where it is handled.
 */
import { IconSchool } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { CALENDAR_ITEM_KIND } from "../api/generated";
import type { CalendarItem } from "../api/types";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { deadlineTime, isOverdue } from "../lib/calendar";
import { courseTone } from "../lib/courseColor";
import { dirOf } from "../lib/text";
import { CourseDot } from "./CourseDot";

interface CalendarAgendaItemProps {
  /** The item. */
  item: CalendarItem;
  /** Today's date, to mark overdue tasks. */
  today: string;
  /** Show which course the item belongs to (the Control Center mixes every course). */
  showCourse: boolean;
}

/**
 * Render one agenda card. Tasks open the course's task list, exams the course desk.
 *
 * @param props The item, today and whether to show its course.
 * @returns The card link.
 */
export function CalendarAgendaItem({ item, today, showCourse }: CalendarAgendaItemProps) {
  const { t } = useTranslation();
  const exam = item.kind === CALENDAR_ITEM_KIND.EXAM;
  const to = exam ? ROUTES.course(item.course_id) : ROUTES.section(item.course_id, "tasks");
  return (
    <Link
      to={to}
      className="kh-cal-item"
      data-course-tone={courseTone(item.course_id)}
      data-kind={item.kind}
      data-overdue={isOverdue(item, today) || undefined}
    >
      <span className="kh-cal-item-time">
        {exam ? (
          <IconSchool size={ICON_SIZE.TEXT} aria-hidden />
        ) : (
          item.due_at && (
            <span className="kh-num" dir="ltr">
              {deadlineTime(item.due_at)}
            </span>
          )
        )}
      </span>
      <CourseDot courseId={item.course_id} />
      <span className="kh-cal-item-body">
        <span className="kh-cal-item-title" dir={dirOf(item.title)}>
          {exam ? t("tasks.kinds.exam") : item.title}
        </span>
        <span className="kh-cal-item-meta">
          {exam && <span dir={dirOf(item.course_name)}>{item.course_name}</span>}
          {item.task_status && <span>{t(`tasks.statuses.${item.task_status}`)}</span>}
          {item.weight_pct != null && <span>{t("tasks.weight", { weight: item.weight_pct })}</span>}
        </span>
      </span>
      {showCourse && (
        <span className="kh-course-pill" dir={dirOf(item.course_code)}>
          {item.course_code}
        </span>
      )}
    </Link>
  );
}
