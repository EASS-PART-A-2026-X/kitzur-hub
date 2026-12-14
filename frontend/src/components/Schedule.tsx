/**
 * The Desk's schedule: a course's open tasks as a table, earliest deadline first.
 */
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { TASK_KIND, TASK_STATUS } from "../api/generated";
import type { Task } from "../api/types";
import { daysUntil, formatNumericDate } from "../lib/dates";
import { relativeDays } from "../lib/format";
import { dirOf } from "../lib/text";

interface ScheduleProps {
  /** Open tasks, already sorted by due date. */
  tasks: Task[];
  /** Where "all tasks" leads. */
  tasksHref: string;
}

/**
 * Render the schedule table.
 *
 * @param props The open tasks and the link to the full task list.
 * @returns The schedule section.
 */
export function Schedule({ tasks, tasksHref }: ScheduleProps) {
  const { t } = useTranslation();
  const headingId = useId();

  return (
    <section className="kh-schedule" aria-labelledby={headingId}>
      <div className="kh-section-head">
        <h2 id={headingId}>{t("desk.schedule")}</h2>
        <Link to={tasksHref} className="kh-text-link">
          {t("desk.allTasks")}
        </Link>
      </div>
      {tasks.length === 0 ? (
        <p className="kh-muted">{t("desk.scheduleEmpty")}</p>
      ) : (
        <div className="kh-table-scroll">
          <table className="kh-table">
            <thead>
              <tr>
                <th scope="col">{t("desk.columns.due")}</th>
                <th scope="col">{t("desk.columns.task")}</th>
                <th scope="col">{t("desk.columns.weight")}</th>
                <th scope="col">{t("desk.columns.status")}</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task) => (
                <ScheduleRow key={task.id} task={task} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * One task row: due date and distance, title, weight and status.
 *
 * @param props The task.
 * @returns The table row.
 */
function ScheduleRow({ task }: { task: Task }) {
  const { t } = useTranslation();
  const days = task.due_at ? daysUntil(task.due_at) : null;
  // Red wins over yellow: an overdue exam is an error first.
  const dateClass =
    days !== null && days < 0 ? "kh-overdue" : task.kind === TASK_KIND.EXAM ? "kh-on-exam" : "";

  return (
    <tr>
      <td>
        {task.due_at && days !== null ? (
          <>
            <span className={`kh-num ${dateClass}`}>{formatNumericDate(task.due_at)}</span>{" "}
            <span className={days < 0 ? "kh-overdue kh-small" : "kh-muted kh-small"}>
              {relativeDays(t, days)}
            </span>
          </>
        ) : (
          <span className="kh-muted kh-small">{t("tasks.noDueDate")}</span>
        )}
      </td>
      <td dir={dirOf(task.title)}>{task.title}</td>
      <td>{task.weight_pct != null && <span className="kh-num">{task.weight_pct}%</span>}</td>
      <td className={task.status === TASK_STATUS.DOING ? undefined : "kh-muted"}>
        {t(`tasks.statuses.${task.status}`)}
      </td>
    </tr>
  );
}
