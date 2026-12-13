/**
 * Tasks page: status filter, task list, and create/edit/delete.
 */
import { Button, Group, SegmentedControl } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { TaskStatusValues } from "../api/generated";
import type { Task, TaskStatus } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { TaskFormModal } from "../components/TaskFormModal";
import { TaskRow } from "../components/TaskRow";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useNotify } from "../hooks/useNotify";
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
  const notify = useNotify();
  const [filter, setFilter] = useState<TaskStatus | typeof ALL>(ALL);
  const tasks = useTasks(course.id, filter === ALL ? null : filter);
  const update = useUpdateTask(course.id);
  const remove = useDeleteTask(course.id);
  const [formOpen, form] = useDisclosure(false);
  const [editing, setEditing] = useState<Task | undefined>();
  const [deleting, setDeleting] = useState<Task | null>(null);

  /** Open the form, empty for a new task or filled for an existing one. */
  const openForm = (task?: Task) => {
    setEditing(task);
    form.open();
  };

  /** Delete the task chosen in the confirmation dialog. */
  const confirmDelete = () => {
    if (!deleting) return;
    remove.mutate(deleting.id, {
      onSuccess: () => notify.success(t("tasks.deleted")),
      onError: notify.error,
      onSettled: () => setDeleting(null),
    });
  };

  return (
    <div className="kh-page">
      <PageTitle>{t("nav.sections.tasks")}</PageTitle>
      <Group justify="space-between">
        <SegmentedControl
          aria-label={t("tasks.filterLabel")}
          value={filter}
          onChange={(value) => (value === ALL || isTaskStatus(value)) && setFilter(value)}
          data={[
            { value: ALL, label: t("tasks.filterAll") },
            ...TaskStatusValues.map((s) => ({ value: s, label: t(`tasks.statuses.${s}`) })),
          ]}
        />
        <Button onClick={() => openForm()}>{t("tasks.new")}</Button>
      </Group>

      <QueryState
        query={tasks}
        empty={t("tasks.empty")}
        emptyAction={{ label: t("tasks.emptyAction"), onClick: () => openForm() }}
      >
        {(items) => (
          <ul className="kh-rows" aria-label={t("tasks.listLabel")}>
            {items.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                busy={update.isPending && update.variables?.taskId === task.id}
                onStatusChange={(status) =>
                  update.mutate({ taskId: task.id, changes: { status } }, { onError: notify.error })
                }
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
