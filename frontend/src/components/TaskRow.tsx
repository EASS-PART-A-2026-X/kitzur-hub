/**
 * One task row in the task table, with inline status change; edit and delete sit in a row menu.
 */
import { Checkbox, Select, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { TASK_ORIGIN, TASK_STATUS, TaskStatusValues } from "../api/generated";
import type { Task, TaskStatus } from "../api/types";
import { ROUTES } from "../config/constants";
import { formatClock } from "../lib/format";
import { isTaskStatus } from "../lib/guards";
import { taskCheckId } from "../lib/tasks";
import { dirOf } from "../lib/text";
import { RowActionsMenu } from "./RowActionsMenu";
import { TaskCalendarMenu } from "./TaskCalendarMenu";
import { TaskDueFacts } from "./TaskDueFacts";

/** Fits the longest status label inside the bordered pill padding without truncating it. */
const STATUS_SELECT_WIDTH = 120;

/** Status to text colour: work in progress is the current item, finished work steps back. */
const STATUS_CLASS: Record<TaskStatus, string> = {
  todo: "kh-status-todo",
  doing: "kh-status-doing",
  done: "kh-status-done",
};

interface TaskRowProps {
  task: Task;
  /** Disables the status control while a change is being saved. */
  busy?: boolean;
  onStatusChange: (status: TaskStatus) => void;
  /** The checkbox: mark done, or reopen. */
  onToggleDone: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/**
 * Render a task. Finished tasks are muted and show no urgency.
 *
 * @param props The task and its action handlers.
 * @returns The row.
 */
export function TaskRow({
  task,
  busy = false,
  onStatusChange,
  onToggleDone,
  onEdit,
  onDelete,
}: TaskRowProps) {
  const { t } = useTranslation();
  const done = task.status === TASK_STATUS.DONE;
  const fromLecture = task.origin === TASK_ORIGIN.LECTURE;
  const lectureTime =
    task.lecture_id != null && task.segment_index != null && task.start_sec != null
      ? formatClock(task.start_sec)
      : null;
  return (
    <li className={done ? "kh-row-done" : undefined}>
      <div className="kh-task-row-main">
        <Checkbox
          id={taskCheckId(task.id)}
          className="kh-task-check"
          checked={done}
          disabled={busy}
          aria-label={t(done ? "tasks.markOpen" : "tasks.markDone", { title: task.title })}
          onChange={onToggleDone}
        />
        <div className="kh-shrink">
          <div className="kh-row-title-line">
            <div className="kh-row-title">
              <span dir={dirOf(task.title)}>{task.title}</span>
            </div>
            {fromLecture && <span className="kh-tag">{t("tasks.fromLecture")}</span>}
          </div>
          <div className="kh-row-meta">
            <span>{t(`tasks.kinds.${task.kind}`)}</span>
            <TaskDueFacts task={task} />
            {lectureTime && task.lecture_id != null && task.segment_index != null && (
              <Link
                className="kh-text-action kh-ts"
                dir="ltr"
                aria-label={t("tasks.jumpLabel", { time: lectureTime })}
                to={ROUTES.lectureSegment(task.course_id, task.lecture_id, task.segment_index)}
              >
                {t("tasks.jump", { time: lectureTime })}
              </Link>
            )}
          </div>
          {fromLecture && task.quote && (
            <Text size="xs" className="kh-la-quote" dir={dirOf(task.quote)}>
              {task.quote}
            </Text>
          )}
        </div>
      </div>
      <div className="kh-row-actions">
        <Select
          aria-label={`${t("tasks.fields.status")}: ${task.title}`}
          w={STATUS_SELECT_WIDTH}
          size="xs"
          variant="default"
          value={task.status}
          disabled={busy}
          allowDeselect={false}
          data={TaskStatusValues.map((s) => ({ value: s, label: t(`tasks.statuses.${s}`) }))}
          onChange={(value) => isTaskStatus(value) && onStatusChange(value)}
          classNames={{ input: `kh-task-status kh-strong ${STATUS_CLASS[task.status]}` }}
        />
        {task.due_at && !done && <TaskCalendarMenu task={task} dueAt={task.due_at} />}
        <RowActionsMenu
          label={t("tasks.actions", { title: task.title })}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      </div>
    </li>
  );
}
