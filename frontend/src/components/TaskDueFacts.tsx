/**
 * A task's deadline, days left and grade weight, as spans of the caller's meta line.
 */
import { useTranslation } from "react-i18next";
import { TASK_STATUS } from "../api/generated";
import type { Task } from "../api/types";
import { formatLocal } from "../lib/dates";
import { DaysLeftBadge } from "./DaysLeftBadge";

/**
 * Render the deadline facts shared by the task list and a lecture's extracted tasks.
 *
 * @param props The task.
 * @returns The facts.
 */
export function TaskDueFacts({ task }: { task: Task }) {
  const { t, i18n } = useTranslation();
  return (
    <>
      <span className="kh-figures">
        {task.due_at ? formatLocal(task.due_at, i18n.language) : t("tasks.noDueDate")}
      </span>
      {task.due_at && <DaysLeftBadge dueAt={task.due_at} done={task.status === TASK_STATUS.DONE} />}
      {task.weight_pct != null && (
        <span className="kh-figures">{t("tasks.weight", { weight: task.weight_pct })}</span>
      )}
    </>
  );
}
