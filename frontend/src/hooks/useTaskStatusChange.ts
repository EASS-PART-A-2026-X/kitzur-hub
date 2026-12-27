/**
 * Changing a task's status from its row: undo toast, busy rows and keyboard focus.
 */
import { type RefObject, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { TASK_STATUS } from "../api/generated";
import type { Task, TaskStatus } from "../api/types";
import { leavesList, neighbourIds, type TaskFilter, taskCheckId } from "../lib/tasks";
import { useNotify } from "./useNotify";
import { useUpdateTask } from "./useTasks";

/** A toast is on its way out after its undo button was used, so focus in it has no place either. */
const TOAST_SELECTOR = '[role="alert"]';

/** Where focus goes once a change ended. */
interface FocusPlan {
  /** The control that made the change, tried first; null when its row left the list. */
  origin: HTMLElement | null;
  /** The changed task, whose own row may still hold focus. */
  taskId: number;
  /** Rows to try next, best first. */
  ids: readonly number[];
  /** Focus the page heading when no row can take it. */
  orHeading: boolean;
}

/**
 * Whether the keyboard has no place on the page: on nothing, in a toast, or on the changed row.
 *
 * @param taskId The changed task.
 * @returns False when the user already moved on, so focus must not be taken from them.
 */
function focusIsLost(taskId: number): boolean {
  const active = document.activeElement;
  if (active === null || active === document.body || active.closest(TOAST_SELECTOR)) return true;
  const row = document.getElementById(taskCheckId(taskId))?.closest("li");
  return row?.contains(active) ?? false;
}

/**
 * Follow a focus plan.
 *
 * @param plan The control and rows to try, in order.
 * @returns True when one of them took focus.
 */
function placeFocus({ origin, ids }: FocusPlan): boolean {
  const checks = ids.map((id) => document.getElementById(taskCheckId(id)));
  return [origin, ...checks].some((target) => {
    if (!target?.isConnected || target.matches(":disabled")) return false;
    target.focus();
    return document.activeElement === target;
  });
}

/**
 * Hook for the status controls of the task rows.
 *
 * Developer note: a row's controls are disabled while its change is saved, which drops keyboard
 * focus, and a finished task leaves its list. So focus is placed again after every change, in an
 * effect, once the row is enabled or gone. An undone task returns only after a refetch, so its
 * plan waits for the row.
 *
 * @param courseId The tasks' course.
 * @param tasks Every task on the page, in display order.
 * @param filter The active status filter.
 * @param headingRef The page heading, focused when no task is left in the list.
 * @returns The tasks being saved, and handlers for the status select and the checkbox.
 */
export function useTaskStatusChange(
  courseId: number,
  tasks: readonly Task[],
  filter: TaskFilter,
  headingRef: RefObject<HTMLHeadingElement | null>,
) {
  const { t } = useTranslation();
  const notify = useNotify();
  const update = useUpdateTask(courseId, (error, taskId) =>
    notify.errorAbout(tasks.find(({ id }) => id === taskId)?.title ?? "", error),
  );
  /** Tasks whose status is being saved; several rows can be in flight at once. */
  const [savingIds, setSavingIds] = useState<readonly number[]>([]);
  /** What each task was before it was marked done here, so unchecking it brings that back. */
  const beforeDone = useRef(new Map<number, TaskStatus>());
  const focusPlan = useRef<FocusPlan | null>(null);

  useEffect(() => {
    const plan = focusPlan.current;
    if (!plan) return;
    if (focusIsLost(plan.taskId) && !placeFocus(plan)) {
      if (!plan.orHeading) return;
      headingRef.current?.focus();
    }
    focusPlan.current = null;
  });

  /** Save one status and plan the focus; the row stays disabled until its own request ends. */
  const save = async (task: Task, status: TaskStatus, planFor: (saved: boolean) => FocusPlan) => {
    setSavingIds((ids) => [...ids, task.id]);
    // The mutation already reported a failure, so the row only has to be released.
    const saved = await update.mutateAsync({ taskId: task.id, changes: { status } }).then(
      () => true,
      () => false,
    );
    focusPlan.current = planFor(saved);
    setSavingIds((ids) => ids.filter((id) => id !== task.id));
    return saved;
  };

  /** Bring back the exact status from before a change, and put focus on the returned row. */
  const undo = (task: Task, previous: TaskStatus) => {
    void save(task, previous, () => ({
      origin: null,
      taskId: task.id,
      ids: [task.id],
      orHeading: false,
    }));
  };

  /** Change a status; a row that leaves its list says so in a toast with undo. */
  const changeStatus = async (task: Task, status: TaskStatus) => {
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const leaves = leavesList(task.status, status, filter);
    if (status === TASK_STATUS.DONE) beforeDone.current.set(task.id, task.status);
    const saved = await save(task, status, (done) => ({
      origin: done && leaves ? null : origin,
      taskId: task.id,
      ids: done && leaves ? neighbourIds(tasks, task, filter) : [task.id],
      orHeading: done && leaves,
    }));
    if (!saved || !leaves) return;
    notify.successWithUndo(
      t("tasks.statusChanged", { title: task.title, status: t(`tasks.statuses.${status}`) }),
      () => undo({ ...task, status }, task.status),
    );
  };

  /** Mark a task done, or reopen it with the status it had before. */
  const toggleDone = (task: Task) =>
    changeStatus(
      task,
      task.status === TASK_STATUS.DONE
        ? (beforeDone.current.get(task.id) ?? TASK_STATUS.TODO)
        : TASK_STATUS.DONE,
    );

  return { savingIds, changeStatus, toggleDone };
}
