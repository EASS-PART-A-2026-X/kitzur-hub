/**
 * Tasks page: status filter, task list, and create/edit/delete.
 */
import { Button, Group, SegmentedControl } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { TaskStatusValues } from "../api/generated";
import type { Task, TaskStatus } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { TaskFormModal } from "../components/TaskFormModal";
import { TaskRow } from "../components/TaskRow";
import { ICON_SIZE } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useNotify } from "../hooks/useNotify";
import { usePageTitle } from "../hooks/usePageTitle";
import { useDeleteTask, useTasks, useUpdateTask } from "../hooks/useTasks";
import { isTaskStatus } from "../lib/guards";

const ALL = "all";

/**
 * List the course's tasks with the shared four states.
 *
 * @returns The page content.
 */
export function TasksPage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  usePageTitle(t("nav.sections.tasks"), course.name);
  const notify = useNotify();
  const [filter, setFilter] = useState<TaskStatus | typeof ALL>(ALL);
  const tasks = useTasks(course.id, filter === ALL ? null : filter);
  const update = useUpdateTask(course.id, notify.error);
  const remove = useDeleteTask(course.id, notify.error);
  const [formOpen, form] = useDisclosure(false);
  const [editing, setEditing] = useState<Task | undefined>();
  /** Tasks whose status is being saved; several rows can be in flight at once. */
  const [savingIds, setSavingIds] = useState<readonly number[]>([]);
  const [deleting, setDeleting] = useState<Task | null>(null);

  /** Open the form, empty for a new task or filled for an existing one. */
  const openForm = (task?: Task) => {
    setEditing(task);
    form.open();
  };

  /** Save a row's new status, keeping its controls disabled until its own request ends. */
  const changeStatus = async (taskId: number, status: TaskStatus) => {
    setSavingIds((ids) => [...ids, taskId]);
    // The hook already reported a failure, so the row only has to be released.
    await update.mutateAsync({ taskId, changes: { status } }).catch(() => undefined);
    setSavingIds((ids) => ids.filter((id) => id !== taskId));
  };

  /** Delete the task chosen in the confirmation dialog. */
  const confirmDelete = () => {
    if (!deleting) return;
    remove.mutate(deleting.id, {
      onSuccess: () => notify.success(t("tasks.deleted")),
      onSettled: () => setDeleting(null),
    });
  };

  return (
    <div className="kh-page kh-page-narrow">
      <PageTitle>{t("nav.sections.tasks")}</PageTitle>
      <Group gap="sm">
        <SegmentedControl
          aria-label={t("tasks.filterLabel")}
          value={filter}
          onChange={(value) => (value === ALL || isTaskStatus(value)) && setFilter(value)}
          data={[
            { value: ALL, label: t("tasks.filterAll") },
            ...TaskStatusValues.map((s) => ({ value: s, label: t(`tasks.statuses.${s}`) })),
          ]}
        />
        <Button
          leftSection={<IconPlus size={ICON_SIZE.TEXT} aria-hidden />}
          onClick={() => openForm()}
        >
          {t("tasks.new")}
        </Button>
      </Group>

      <QueryState
        query={tasks}
        empty={
          filter === ALL
            ? t("tasks.empty")
            : t("tasks.emptyFiltered", { status: t(`tasks.statuses.${filter}`) })
        }
        emptyAction={
          filter === ALL ? undefined : { label: t("tasks.showAll"), onClick: () => setFilter(ALL) }
        }
      >
        {(items) => (
          <ul className="kh-rows" aria-label={t("tasks.listLabel")}>
            {items.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                busy={savingIds.includes(task.id)}
                onStatusChange={(status) => void changeStatus(task.id, status)}
                onEdit={() => openForm(task)}
                onDelete={() => setDeleting(task)}
              />
            ))}
          </ul>
        )}
      </QueryState>

      <TaskFormModal courseId={course.id} opened={formOpen} onClose={form.close} task={editing} />
      <ConfirmDialog
        opened={deleting !== null}
        title={t("tasks.deleteTitle")}
        message={t("tasks.deleteConfirm", { title: deleting?.title ?? "" })}
        loading={remove.isPending}
        onConfirm={confirmDelete}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
