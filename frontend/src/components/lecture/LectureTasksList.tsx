/**
 * Tasks extracted from one lecture, one compact row each on its summary tab, with timestamp jumps
 * and a one-click button that removes the task from the course task list.
 */
import { Button } from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { TASK_STATUS } from "../../api/generated";
import type { Task } from "../../api/types";
import { ICON_SIZE, ROUTES } from "../../config/constants";
import { dirOf } from "../../lib/text";
import { TaskDueFacts } from "../TaskDueFacts";
import { TimestampJump } from "./TimestampJump";

interface LectureTasksListProps {
  courseId: number;
  tasks: Task[];
  /** Task id currently being dismissed, or null. */
  dismissingId: number | null;
  onDismiss: (task: Task) => void;
  /** Show the transcript words at a block, highlighting a quote when given. */
  onJump: (segmentIndex: number, quote?: string | null) => void;
}

/**
 * List the tasks automatically added from this lecture, each with a timestamp that shows the
 * lecturer's words and a one-click dismiss button.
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
  const { t } = useTranslation();
  if (tasks.length === 0) return null;
  return (
    <section className="kh-la-panel" aria-label={t("lectureAnalysis.tasksTitle")}>
      <header className="kh-la-tasks-head">
        <h2 className="kh-la-heading">{t("lectureAnalysis.tasksTitle")}</h2>
        <Link className="kh-text-action" to={ROUTES.section(courseId, "tasks")}>
          {t("lectureAnalysis.tasksAllLink")}
        </Link>
      </header>
      <ul className="kh-la-list">
        {tasks.map((task) => {
          return (
            <li key={task.id} className="kh-la-task-item">
              <div className="kh-la-task-main">
                <span className="kh-tag">{t(`tasks.kinds.${task.kind}`)}</span>
                {task.status !== TASK_STATUS.TODO && (
                  <span className="kh-tag">{t(`tasks.statuses.${task.status}`)}</span>
                )}
                <h3 className="kh-la-item-title" dir={dirOf(task.title)}>
                  {task.title}
                </h3>
                {task.segment_index != null && task.start_sec != null && (
                  <TimestampJump
                    seconds={task.start_sec}
                    onJump={() => onJump(task.segment_index ?? 0, task.quote)}
                  />
                )}
                <div className="kh-row-meta">
                  <TaskDueFacts task={task} />
                </div>
              </div>
              {task.status !== TASK_STATUS.DONE && (
                <Button
                  variant="subtle"
                  color="dark"
                  size="xs"
                  className="kh-la-task-dismiss"
                  loading={dismissingId === task.id}
                  leftSection={<IconX size={ICON_SIZE.MENU} aria-hidden />}
                  aria-label={t("lectureAnalysis.taskDismissLabel", { title: task.title })}
                  onClick={() => onDismiss(task)}
                >
                  {t("lectureAnalysis.taskDismiss")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
