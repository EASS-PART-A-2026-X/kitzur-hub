/**
 * The tasks of the page: open ones first, finished ones folded into a group below.
 */
import { Stack, Text, UnstyledButton } from "@mantine/core";
import { IconChevronDown } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { TASK_STATUS } from "../api/generated";
import type { Task } from "../api/types";
import { ICON_SIZE } from "../config/constants";
import { TaskList, type TaskListActions } from "./TaskList";

interface TaskSectionsProps extends TaskListActions {
  tasks: readonly Task[];
  /** Fold finished tasks into their own group; off when a filter already picked one status. */
  split: boolean;
  doneOpen: boolean;
  onToggleDoneGroup: () => void;
}

/**
 * Show open tasks, then a button that opens the finished ones.
 *
 * @param props The tasks, the group's state and the row handlers.
 * @returns The lists.
 */
export function TaskSections({
  tasks,
  split,
  doneOpen,
  onToggleDoneGroup,
  ...actions
}: TaskSectionsProps) {
  const { t } = useTranslation();
  if (!split) return <TaskList tasks={tasks} label={t("tasks.listLabel")} {...actions} />;
  const open = tasks.filter((task) => task.status !== TASK_STATUS.DONE);
  const done = tasks.filter((task) => task.status === TASK_STATUS.DONE);
  return (
    <Stack gap="md">
      {open.length > 0 ? (
        <TaskList tasks={open} label={t("tasks.listLabel")} {...actions} />
      ) : (
        <Text className="kh-muted">{t("tasks.allDone")}</Text>
      )}
      {done.length > 0 && (
        <section>
          <UnstyledButton
            className="kh-done-toggle"
            aria-expanded={doneOpen}
            onClick={onToggleDoneGroup}
          >
            <IconChevronDown size={ICON_SIZE.TEXT} aria-hidden />
            {t("tasks.doneGroup", { count: done.length })}
          </UnstyledButton>
          {doneOpen && <TaskList tasks={done} label={t("tasks.doneListLabel")} {...actions} />}
        </section>
      )}
    </Stack>
  );
}
