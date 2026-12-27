/**
 * One finished task, as a short row with a way back.
 */
import { Button } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE } from "../config/constants";
import { type TaskItemProps, taskActionId } from "../lib/tasks";
import { dirOf } from "../lib/text";
import { RowActionsMenu } from "./RowActionsMenu";

/**
 * Render a finished task: no urgency and no details, only its name and the reopen button.
 *
 * @param props The task and its action handlers.
 * @returns The row's list item.
 */
export function TaskDoneRow({ task, busy, onToggleDone, onEdit, onDelete }: TaskItemProps) {
  const { t } = useTranslation();
  return (
    <li className="kh-task-card kh-task-done-row">
      <IconCheck className="kh-task-done-mark" size={ICON_SIZE.TEXT} aria-hidden />
      <div className="kh-task-title">
        <span dir={dirOf(task.title)}>{task.title}</span>
      </div>
      <Button
        id={taskActionId(task.id)}
        variant="subtle"
        color="gray"
        size="sm"
        disabled={busy}
        aria-label={t("tasks.reopenLabel", { title: task.title })}
        onClick={onToggleDone}
      >
        {t("tasks.reopen")}
      </Button>
      <RowActionsMenu
        label={t("tasks.actions", { title: task.title })}
        onEdit={onEdit}
        onDelete={onDelete}
      />
    </li>
  );
}
