/**
 * Tasks page: tasks to do, in progress and done, and create/edit/delete.
 */
import { Button } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconPlus } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { TASK_STATUS } from "../api/generated";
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
  const tasks = useTasks(course.id);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const status = useTaskStatusChange(course.id, tasks.data ?? [], headingRef);
  const remove = useDeleteTask(course.id, notify.error);
  const [formOpen, form] = useDisclosure(false);
  const [editing, setEditing] = useState<Task | undefined>();
  const [allDone, setAllDone] = useState(false);
  const [deleting, setDeleting] = useState<Task | null>(null);

  /** Open the form, empty for a new task or filled for an existing one. */
  const openForm = (task?: Task) => {
    setEditing(task);
    form.open();
  };

  /** Show a task that was just added, even when it is finished and past the few that show. */
  const reveal = (task: Task) => {
    if (task.status === TASK_STATUS.DONE) setAllDone(true);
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
      <div className="kh-task-top">
        <PageTitle headingRef={headingRef}>{t("nav.sections.tasks")}</PageTitle>
        <Button
          leftSection={<IconPlus size={ICON_SIZE.TEXT} aria-hidden />}
          onClick={() => openForm()}
        >
          {t("tasks.new")}
        </Button>
      </div>

      <QueryState query={tasks} empty={t("tasks.empty")}>
        {(items) => (
          <TaskSections
            tasks={items}
            allDone={allDone}
            onShowAllDone={() => setAllDone(true)}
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
