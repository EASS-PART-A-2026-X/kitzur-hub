/**
 * One task row in the task table, with inline status change; edit and delete sit in a row menu.
 */
import { ActionIcon, Menu, Select, Text } from "@mantine/core";
import { IconPencil, IconSettings, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { TASK_ORIGIN, TASK_STATUS, TaskStatusValues } from "../api/generated";
import type { Task, TaskStatus } from "../api/types";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { formatLocal } from "../lib/dates";
import { formatClock } from "../lib/format";
import { isTaskStatus } from "../lib/guards";
import { dirOf } from "../lib/text";
import { DaysLeftBadge } from "./DaysLeftBadge";

/** Fits the longest status label inside the bordered pill padding without truncating it. */
const STATUS_SELECT_WIDTH = 120;

/** A short pop keeps the menu feeling attached to the gear without slowing the user down. */
const MENU_TRANSITION_MS = 150;

const MENU_TRANSITION = { transition: "pop", duration: MENU_TRANSITION_MS } as const;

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
  onEdit: () => void;
  onDelete: () => void;
}

/**
 * Render a task. Finished tasks are muted and show no urgency.
 *
 * @param props The task and its action handlers.
 * @returns The row.
 */
export function TaskRow({ task, busy = false, onStatusChange, onEdit, onDelete }: TaskRowProps) {
  const { t, i18n } = useTranslation();
  const done = task.status === TASK_STATUS.DONE;
  const fromLecture = task.origin === TASK_ORIGIN.LECTURE;
  const lectureTime =
    task.lecture_id != null && task.segment_index != null && task.start_sec != null
      ? formatClock(task.start_sec)
      : null;
  return (
    <li className={done ? "kh-row-done" : undefined}>
      <div>
        <div className="kh-row-title-line">
          <div className="kh-row-title" dir={dirOf(task.title)}>
            {task.title}
          </div>
          {fromLecture && <span className="kh-tag">{t("tasks.fromLecture")}</span>}
        </div>
        <div className="kh-row-meta">
          <span>{t(`tasks.kinds.${task.kind}`)}</span>
          <span className="kh-figures">
            {task.due_at ? formatLocal(task.due_at, i18n.language) : t("tasks.noDueDate")}
          </span>
          {task.due_at && <DaysLeftBadge dueAt={task.due_at} done={done} />}
          {task.weight_pct != null && (
            <span className="kh-figures">{t("tasks.weight", { weight: task.weight_pct })}</span>
          )}
          {lectureTime && task.lecture_id != null && task.segment_index != null && (
            <Link
              className="kh-cite-time kh-figures"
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
        {/* Edit and delete sit behind a menu so a stray click cannot start a delete. */}
        <Menu position="bottom-end" transitionProps={MENU_TRANSITION}>
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={t("tasks.actions", { title: task.title })}
            >
              <IconSettings size={ICON_SIZE.TEXT} aria-hidden />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconPencil size={ICON_SIZE.MENU} />} onClick={onEdit}>
              {t("common.edit")}
            </Menu.Item>
            <Menu.Item
              color="red"
              leftSection={<IconTrash size={ICON_SIZE.MENU} />}
              onClick={onDelete}
            >
              {t("common.delete")}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
    </li>
  );
}
