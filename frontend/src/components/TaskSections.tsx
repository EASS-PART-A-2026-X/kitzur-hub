/**
 * The tasks of the page in three sections: to do, in progress and done.
 */
import { Button, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { TASK_STATUS, TaskStatusValues } from "../api/generated";
import type { Task } from "../api/types";
import { DONE_TASKS_SHOWN } from "../config/tasks";
import { tasksInSection } from "../lib/tasks";
import { TaskList, type TaskListActions } from "./TaskList";

/** Locale key of what an empty section says. */
const EMPTY_TEXT = {
  [TASK_STATUS.TODO]: "tasks.emptySection.todo",
  [TASK_STATUS.DOING]: "tasks.emptySection.doing",
  [TASK_STATUS.DONE]: "tasks.emptySection.done",
} as const;

interface TaskSectionsProps extends TaskListActions {
  tasks: readonly Task[];
  /** Show every finished task instead of the latest few. */
  allDone: boolean;
  onShowAllDone: () => void;
}

/**
 * Show every status as its own section, also when it is empty, so the page always reads the same.
 *
 * @param props The tasks, whether all finished ones show, and the row handlers.
 * @returns The sections.
 */
export function TaskSections({ tasks, allDone, onShowAllDone, ...actions }: TaskSectionsProps) {
  const { t } = useTranslation();
  return (
    <div className="kh-task-sections">
      {TaskStatusValues.map((status) => {
        const items = tasksInSection(tasks, status);
        const cut = status === TASK_STATUS.DONE && !allDone && items.length > DONE_TASKS_SHOWN;
        const label = t(`tasks.statuses.${status}`);
        return (
          <section key={status} className="kh-task-section" data-status={status}>
            <h2 className="kh-task-section-title">
              <span className="kh-task-dot" aria-hidden />
              {label}
              <span className="kh-task-count">{items.length}</span>
            </h2>
            {items.length > 0 ? (
              <TaskList
                tasks={cut ? items.slice(0, DONE_TASKS_SHOWN) : items}
                label={label}
                {...actions}
              />
            ) : (
              <Text className="kh-task-empty">{t(EMPTY_TEXT[status])}</Text>
            )}
            {cut && (
              <Button variant="subtle" color="gray" size="sm" onClick={onShowAllDone}>
                {t("tasks.showAllDone", { count: items.length })}
              </Button>
            )}
          </section>
        );
      })}
    </div>
  );
}
