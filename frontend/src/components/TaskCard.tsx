/**
 * One unfinished task: title, time left, details, and the buttons that move it on.
 */
import { Button, Menu, Text, UnstyledButton } from "@mantine/core";
import { IconArrowBackUp, IconCheck } from "@tabler/icons-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { TASK_ORIGIN, TASK_STATUS } from "../api/generated";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { formatDate } from "../lib/dates";
import { formatClock } from "../lib/format";
import { type TaskItemProps, taskActionId } from "../lib/tasks";
import { dirOf } from "../lib/text";
import { DaysLeftBadge } from "./DaysLeftBadge";
import { RowActionsMenu } from "./RowActionsMenu";
import { TaskCalendarItems } from "./TaskCalendarItems";

/**
 * Render an unfinished task. Every card has the same parts in the same places.
 *
 * @param props The task and its action handlers.
 * @returns The card's list item.
 */
export function TaskCard({
  task,
  busy,
  onStatusChange,
  onToggleDone,
  onEdit,
  onDelete,
}: TaskItemProps) {
  const { t } = useTranslation();
  const [quoteOpen, setQuoteOpen] = useState(false);
  const quoteId = useId();
  const doing = task.status === TASK_STATUS.DOING;
  const fromLecture = task.origin === TASK_ORIGIN.LECTURE;
  const quote = fromLecture ? task.quote : null;
  const lectureTime =
    task.lecture_id != null && task.segment_index != null && task.start_sec != null
      ? formatClock(task.start_sec)
      : null;
  return (
    <li className="kh-task-card">
      <div className="kh-task-card-head">
        <div className="kh-task-title">
          <span dir={dirOf(task.title)}>{task.title}</span>
        </div>
        <span className="kh-task-due">
          {task.due_at ? (
            <DaysLeftBadge dueAt={task.due_at} />
          ) : (
            <span className="kh-muted">{t("tasks.noDueDate")}</span>
          )}
        </span>
      </div>
      <div className="kh-row-meta">
        <span>{t(`tasks.kinds.${task.kind}`)}</span>
        {task.due_at && <span className="kh-num">{formatDate(task.due_at)}</span>}
        {task.weight_pct != null && (
          <span className="kh-figures">{t("tasks.weight", { weight: task.weight_pct })}</span>
        )}
        {fromLecture && <span>{t("tasks.fromLecture")}</span>}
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
        {quote && (
          <UnstyledButton
            className="kh-text-action kh-task-quote-toggle"
            aria-expanded={quoteOpen}
            aria-controls={quoteId}
            onClick={() => setQuoteOpen((shown) => !shown)}
          >
            {t(quoteOpen ? "tasks.hideQuote" : "tasks.showQuote")}
          </UnstyledButton>
        )}
      </div>
      {quote && (
        <Text id={quoteId} hidden={!quoteOpen} className="kh-la-quote" dir={dirOf(quote)}>
          {quote}
        </Text>
      )}
      <div className="kh-task-card-foot">
        <Button
          id={taskActionId(task.id)}
          className="kh-task-finish"
          variant="outline"
          size="sm"
          disabled={busy}
          leftSection={<IconCheck size={ICON_SIZE.TEXT} aria-hidden />}
          aria-label={t("tasks.finishLabel", { title: task.title })}
          onClick={onToggleDone}
        >
          {t("tasks.finish")}
        </Button>
        {!doing && (
          <Button
            variant="subtle"
            color="gray"
            size="sm"
            disabled={busy}
            aria-label={t("tasks.startLabel", { title: task.title })}
            onClick={() => onStatusChange(TASK_STATUS.DOING)}
          >
            {t("tasks.start")}
          </Button>
        )}
        <RowActionsMenu
          className="kh-task-menu"
          label={t("tasks.actions", { title: task.title })}
          onEdit={onEdit}
          onDelete={onDelete}
        >
          {doing && (
            <Menu.Item
              disabled={busy}
              leftSection={<IconArrowBackUp size={ICON_SIZE.MENU} aria-hidden />}
              onClick={() => onStatusChange(TASK_STATUS.TODO)}
            >
              {t("tasks.backToTodo")}
            </Menu.Item>
          )}
          {task.due_at && <TaskCalendarItems task={task} dueAt={task.due_at} />}
        </RowActionsMenu>
      </div>
    </li>
  );
}
