/**
 * Removing a task found in a lecture, with a way to take it back.
 */
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api, request } from "../api/client";
import type { Lecture, Task } from "../api/types";
import { HTTP_METHOD } from "../config/constants";
import { useNotify } from "./useNotify";
import { useDeleteTask, useInvalidateTasks } from "./useTasks";

/**
 * Put a removed task back into its lecture, with everything it had except its id.
 *
 * @param lecture The task's lecture.
 * @returns The mutation; call `mutate(task)`.
 */
function useRestoreLectureTask(lecture: Pick<Lecture, "id" | "course_id">) {
  const { t } = useTranslation();
  const notify = useNotify();
  const invalidate = useInvalidateTasks(lecture.course_id);
  return useMutation({
    mutationFn: ({ title, kind, due_at, weight_pct, status, segment_index, quote }: Task) =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/lectures/{lecture_id}/tasks", {
          params: { path: { lecture_id: lecture.id } },
          body: { title, kind, due_at, weight_pct, status, segment_index, quote },
        }),
      ),
    onSuccess: () => notify.success(t("lectureAnalysis.taskRestored")),
    onError: notify.error,
    onSettled: invalidate,
  });
}

/**
 * Remove a lecture's task at once and offer to undo it.
 *
 * Developer note: the toast follows the promise of its own call, because `mutate` callbacks run
 * only for the latest of several quick removals and each one needs its undo.
 *
 * @param lecture The lecture.
 * @returns The id of the task being removed, or null, and the remove function.
 */
export function useLectureTaskRemoval(lecture: Pick<Lecture, "id" | "course_id">) {
  const { t } = useTranslation();
  const notify = useNotify();
  const remove = useDeleteTask(lecture.course_id, notify.error);
  const restore = useRestoreLectureTask(lecture);
  return {
    removingId: remove.isPending ? (remove.variables ?? null) : null,
    /** Remove a task. @param task The task. */
    removeTask: (task: Task) =>
      void remove.mutateAsync(task.id).then(
        () =>
          notify.successWithUndo(t("lectureAnalysis.taskDismissed"), () => restore.mutate(task)),
        // Already reported by `useDeleteTask`.
        () => undefined,
      ),
  };
}
