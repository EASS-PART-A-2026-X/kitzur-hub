/**
 * The Desk's upcoming deadlines list: up to three open dated tasks plus the course exam date,
 * rendered as plain hairline rows linking to Tasks, or to Exams for the exam date.
 */
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Course, Task } from "../api/types";
import { ROUTES } from "../config/constants";
import { DEADLINE_KIND } from "../config/desk";
import { formatNumericDate } from "../lib/dates";
import { upcomingDeadlines } from "../lib/desk";
import { relativeDays } from "../lib/format";
import { dirOf } from "../lib/text";

interface DeskDeadlinesProps {
  /** The open course. */
  course: Course;
  /** The course's tasks. */
  tasks: Task[];
}

/**
 * Render the next three upcoming deadlines as plain rows, or nothing when there are none.
 *
 * @param props The course and its tasks.
 * @returns The deadlines section, or null when empty.
 */
export function DeskDeadlines({ course, tasks }: DeskDeadlinesProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const deadlines = upcomingDeadlines(tasks, course.exam_date);

  if (deadlines.length === 0) return null;

  const tasksHref = ROUTES.section(course.id, "tasks");
  const examsHref = ROUTES.section(course.id, "exams");
  return (
    <section className="kh-desk-block" aria-labelledby={headingId}>
      <div className="kh-section-head">
        <h2 id={headingId} className="kh-block-title">
          {t("desk.deadlinesHeading")}
        </h2>
        <Link to={tasksHref} className="kh-text-link">
          {t("desk.allTasks")}
        </Link>
      </div>
      <ul className="kh-deadlines">
        {deadlines.map((item) => {
          const isExam = item.kind === DEADLINE_KIND.EXAM;
          const title = isExam ? t("desk.examDeadline") : item.title;
          const daysClass = item.days < 0 ? "kh-overdue" : isExam ? "kh-on-exam" : "kh-muted";
          return (
            <li key={item.id}>
              <Link to={isExam ? examsHref : tasksHref} className="kh-deadline-row">
                <span
                  className={isExam ? "kh-deadline-title kh-on-exam" : "kh-deadline-title"}
                  dir={dirOf(title)}
                >
                  {title}
                </span>
                <span className="kh-deadline-meta">
                  <span className="kh-num kh-muted">{formatNumericDate(item.date)}</span>
                  <span className={daysClass}>{relativeDays(t, item.days)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
