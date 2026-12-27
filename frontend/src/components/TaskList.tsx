/**
 * A list of task rows, used for the open and for the finished tasks.
 */
import type { Task, TaskStatus } from "../api/types";
import { TaskRow } from "./TaskRow";

/** What the rows of every task list on the page share. */
export interface TaskListActions {
  /** Tasks whose status is being saved. */
  savingIds: readonly number[];
  onStatusChange: (task: Task, status: TaskStatus) => void;
  onToggleDone: (task: Task) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
}

interface TaskListProps extends TaskListActions {
  tasks: readonly Task[];
  /** Accessible name of the list. */
  label: string;
}

/**
 * Render tasks as rows.
 *
 * @param props The tasks, the list's name and the row handlers.
 * @returns The list.
 */
export function TaskList({
  tasks,
  label,
  savingIds,
  onStatusChange,
  onToggleDone,
  onEdit,
  onDelete,
}: TaskListProps) {
  return (
    <ul className="kh-rows" aria-label={label}>
      {tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          busy={savingIds.includes(task.id)}
          onStatusChange={(status) => onStatusChange(task, status)}
          onToggleDone={() => onToggleDone(task)}
          onEdit={() => onEdit(task)}
          onDelete={() => onDelete(task)}
        />
      ))}
    </ul>
  );
}
