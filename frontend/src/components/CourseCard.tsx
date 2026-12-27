/**
 * One course in the Control Center grid: name, code, semester, exam countdown, next submission and counts.
 */
import { IconCalendarDue, IconChecklist, IconPresentation, IconSchool } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Course } from "../api/types";
import { DEADLINE_SOON_DAYS, ICON_SIZE, ROUTES } from "../config/constants";
import { courseTone } from "../lib/courseColor";
import { daysUntil, formatDate } from "../lib/dates";
import { dirOf } from "../lib/text";
import { CourseDot } from "./CourseDot";

/**
 * Render a course as a rounded card that opens its desk.
 *
 * @param props The course.
 * @returns The card link.
 */
export function CourseCard({ course }: { course: Course }) {
  const { t } = useTranslation();
  return (
    <Link
      to={ROUTES.course(course.id)}
      className="kh-course-card"
      data-course-tone={courseTone(course.id)}
    >
      <span className="kh-course-card-facts kh-muted kh-small">
        <bdi className="kh-course-pill" dir={dirOf(course.code)}>
          {course.code}
        </bdi>
        <bdi dir={dirOf(course.semester)}>{course.semester}</bdi>
      </span>
      <span className="kh-course-card-name" dir={dirOf(course.name)}>
        {course.name}
      </span>
      {course.exam_date && <ExamBadge examDate={course.exam_date} />}
      {course.next_due_at && (
        <span className="kh-course-card-due kh-small">
          <IconCalendarDue size={ICON_SIZE.TEXT} aria-hidden />
          <span>
            {t("home.courseNextDue")}{" "}
            <span className="kh-num">{formatDate(course.next_due_at)}</span>
          </span>
        </span>
      )}
      <span className="kh-course-card-facts kh-course-card-foot kh-muted kh-small">
        <CourseDot courseId={course.id} />
        <span className="kh-course-card-count">
          <IconPresentation size={ICON_SIZE.TEXT} aria-hidden />
          <span>{t("home.lectures", { count: course.lecture_count })}</span>
        </span>
        <span className="kh-course-card-count">
          <IconChecklist size={ICON_SIZE.TEXT} aria-hidden />
          <span>{t("home.openTasks", { count: course.open_task_count })}</span>
        </span>
      </span>
    </Link>
  );
}

/**
 * The days left to a course exam and its date, bright when it is close.
 *
 * @param props The exam date ("YYYY-MM-DD").
 * @returns The badge.
 */
function ExamBadge({ examDate }: { examDate: string }) {
  const { t } = useTranslation();
  const days = daysUntil(examDate);
  const soon = days >= 0 && days <= DEADLINE_SOON_DAYS;
  return (
    <span className="kh-course-card-exam" data-soon={soon || undefined}>
      <IconSchool size={ICON_SIZE.TEXT} aria-hidden />
      <span>
        {days > 0 ? (
          <>
            <span className="kh-num">{days}</span> {t("desk.daysToExam", { count: days })},{" "}
            <span className="kh-num">{formatDate(examDate)}</span>
          </>
        ) : (
          t(days === 0 ? "desk.examToday" : "desk.examPassed")
        )}
      </span>
    </span>
  );
}
