/**
 * Tasks page: status filter, open tasks above the finished ones, and create/edit/delete.
 */
import { Button, Group, SegmentedControl } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconPlus } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { TASK_STATUS, TaskStatusValues } from "../api/generated";
import type { Task } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { TaskFormModal } from "../components/TaskFormModal";
import { TaskSections } from "../components/TaskSections";
import { ICON_SIZE } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useNotify } from "../hooks/useNotify";
import { usePageTitle } from "../hooks/usePageTitle";
import { useTaskStatusChange } from "../hooks/useTaskStatusChange";
import { useDeleteTask, useTasks } from "../hooks/useTasks";
import { isTaskStatus } from "../lib/guards";
import { ALL_TASKS, type TaskFilter } from "../lib/tasks";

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
  const [filter, setFilter] = useState<TaskFilter>(ALL_TASKS);
  const tasks = useTasks(course.id, filter === ALL_TASKS ? null : filter);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const status = useTaskStatusChange(course.id, tasks.data ?? [], filter, headingRef);
  const remove = useDeleteTask(course.id, notify.error);
  const [formOpen, form] = useDisclosure(false);
  const [editing, setEditing] = useState<Task | undefined>();
  const [doneOpen, setDoneOpen] = useState(false);
  const [deleting, setDeleting] = useState<Task | null>(null);

  /** Open the form, empty for a new task or filled for an existing one. */
  const openForm = (task?: Task) => {
    setEditing(task);
    form.open();
  };

  /** Show a task that was just added, even when the filter or the closed group would hide it. */
  const reveal = (task: Task) => {
    if (filter !== ALL_TASKS && filter !== task.status) setFilter(ALL_TASKS);
    if (task.status === TASK_STATUS.DONE) setDoneOpen(true);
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
      <PageTitle headingRef={headingRef}>{t("nav.sections.tasks")}</PageTitle>
      <Group gap="sm">
        <SegmentedControl
          aria-label={t("tasks.filterLabel")}
          value={filter}
          onChange={(value) => (value === ALL_TASKS || isTaskStatus(value)) && setFilter(value)}
          data={[
            { value: ALL_TASKS, label: t("tasks.filterAll") },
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
          filter === ALL_TASKS
            ? t("tasks.empty")
            : t("tasks.emptyFiltered", { status: t(`tasks.statuses.${filter}`) })
        }
        emptyAction={
          filter === ALL_TASKS
            ? undefined
            : { label: t("tasks.showAll"), onClick: () => setFilter(ALL_TASKS) }
        }
      >
        {(items) => (
          <TaskSections
            tasks={items}
            split={filter === ALL_TASKS}
            doneOpen={doneOpen}
            onToggleDoneGroup={() => setDoneOpen((shown) => !shown)}
            savingIds={status.savingIds}
            onStatusChange={(task, next) => void status.changeStatus(task, next)}
            onToggleDone={(task) => void status.toggleDone(task)}
            onEdit={openForm}
            onDelete={setDeleting}
          />
        )}
      </QueryState>

      <TaskFormModal
        courseId={course.id}
        opened={formOpen}
        onClose={form.close}
        task={editing}
        onCreated={reveal}
      />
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
