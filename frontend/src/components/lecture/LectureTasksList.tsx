/**
 * Tasks extracted from one lecture, shown on its Summary & Radar tab with timestamp jumps
 * and a one-click dismiss action that removes the task from the course task list.
 */
import { Button, Text } from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { TASK_STATUS } from "../../api/generated";
import type { Task } from "../../api/types";
import { ICON_SIZE, ROUTES } from "../../config/constants";
import { formatLocal } from "../../lib/dates";
import { dirOf } from "../../lib/text";
import { DaysLeftBadge } from "../DaysLeftBadge";
import { TimestampJump } from "./TimestampJump";

interface LectureTasksListProps {
  courseId: number;
  tasks: Task[];
  /** Task id currently being dismissed, or null. */
  dismissingId: number | null;
  onDismiss: (taskId: number) => void;
  /** Open the transcript at a block. */
  onJump: (segmentIndex: number) => void;
}

/**
 * List the tasks automatically added from this lecture, each with its lecturer quote and a
 * one-click dismiss button.
 *
 * @param props Course id, extracted tasks, dismissing id and action handlers.
 * @returns The tasks block, or nothing when the lecture has no tasks.
 */
export function LectureTasksList({
  courseId,
  tasks,
  dismissingId,
  onDismiss,
  onJump,
}: LectureTasksListProps) {
  const { t, i18n } = useTranslation();
  if (tasks.length === 0) return null;
  return (
    <section className="kh-la-block kh-la-tasks" aria-label={t("lectureAnalysis.tasksTitle")}>
      <header className="kh-la-tasks-head">
        <h2 className="kh-la-heading">{t("lectureAnalysis.tasksTitle")}</h2>
        <Link className="kh-text-action" to={ROUTES.section(courseId, "tasks")}>
          {t("lectureAnalysis.tasksAllLink")}
        </Link>
      </header>
      <ul className="kh-la-list">
        {tasks.map((task) => {
          const done = task.status === TASK_STATUS.DONE;
          return (
            <li key={task.id} className="kh-la-task-item">
              <div className="kh-la-task-main">
                <div className="kh-la-item-head">
                  <span className="kh-tag">{t(`tasks.kinds.${task.kind}`)}</span>
                  <h3 className="kh-la-item-title" dir={dirOf(task.title)}>
                    {task.title}
                  </h3>
                  {task.segment_index != null && task.start_sec != null && (
                    <TimestampJump
                      seconds={task.start_sec}
                      onJump={() => onJump(task.segment_index ?? 0)}
                    />
                  )}
                </div>
                <div className="kh-row-meta">
                  <span className="kh-figures">
                    {task.due_at ? formatLocal(task.due_at, i18n.language) : t("tasks.noDueDate")}
                  </span>
                  {task.due_at && <DaysLeftBadge dueAt={task.due_at} done={done} />}
                  {task.weight_pct != null && (
                    <span className="kh-figures">
                      {t("tasks.weight", { weight: task.weight_pct })}
                    </span>
                  )}
                </div>
                {task.quote && (
                  <Text size="sm" className="kh-la-quote" dir={dirOf(task.quote)}>
                    {task.quote}
                  </Text>
                )}
              </div>
              <Button
                variant="subtle"
                color="dark"
                size="xs"
                loading={dismissingId === task.id}
                leftSection={<IconX size={ICON_SIZE.MENU} aria-hidden />}
                aria-label={t("lectureAnalysis.taskDismissLabel", { title: task.title })}
                onClick={() => onDismiss(task.id)}
              >
                {t("lectureAnalysis.taskDismiss")}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
