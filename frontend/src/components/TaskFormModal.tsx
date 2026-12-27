/**
 * Create or edit a task in a modal form.
 */
import { Group, NumberInput, Select, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useTranslation } from "react-i18next";
import { FieldLimits, TASK_KIND, TASK_STATUS, TaskStatusValues } from "../api/generated";
import type { Task, TaskCreate, TaskKind, TaskStatus } from "../api/types";
import { TASK_KINDS } from "../config/constants";
import { DATE_INPUT_TYPE, WEIGHT_PCT_MAX, WEIGHT_PCT_MIN } from "../config/forms";
import { useNotify } from "../hooks/useNotify";
import { useServerErrors } from "../hooks/useServerErrors";
import { useCreateTask, useUpdateTask } from "../hooks/useTasks";
import { fromInput, toDateTimeInput } from "../lib/dates";
import { inRange } from "../lib/numbers";
import { DateField } from "./DateField";
import { FormModal } from "./FormModal";

interface TaskFormModalProps {
  courseId: number;
  opened: boolean;
  onClose: () => void;
  /** Task to edit; omit to create a new one. */
  task?: Task;
  /** Receives a task that was just added. */
  onCreated: (task: Task) => void;
}

interface TaskFormValues {
  title: string;
  kind: TaskKind;
  due_at: string;
  weight_pct: number | string;
  status: TaskStatus;
}

/**
 * Initial form values for a task, or defaults for a new one.
 *
 * @param task Existing task, if editing.
 * @returns Form values.
 */
function toValues(task?: Task): TaskFormValues {
  return {
    title: task?.title ?? "",
    kind: task?.kind ?? TASK_KIND.HW,
    due_at: toDateTimeInput(task?.due_at),
    weight_pct: task?.weight_pct ?? "",
    status: task?.status ?? TASK_STATUS.TODO,
  };
}

/**
 * Task form with the same client-then-server validation as the course form.
 *
 * @param props Course, modal state and the task to edit.
 * @returns The modal.
 */
export function TaskFormModal({ courseId, opened, onClose, task, onCreated }: TaskFormModalProps) {
  const { t } = useTranslation();
  const notify = useNotify();
  const applyServerErrors = useServerErrors();
  const create = useCreateTask(courseId);
  const update = useUpdateTask(courseId);

  const form = useForm<TaskFormValues>({
    initialValues: toValues(task),
    validate: {
      title: (value) => (value.trim() ? null : t("validation.missing")),
      weight_pct: (value) =>
        value === "" || inRange(Number(value), WEIGHT_PCT_MIN, WEIGHT_PCT_MAX)
          ? null
          : t("forms.number.range", { min: WEIGHT_PCT_MIN, max: WEIGHT_PCT_MAX }),
    },
  });

  /** Send the form to the server and close on success. */
  const submit = (values: TaskFormValues) => {
    const body: TaskCreate = {
      title: values.title,
      kind: values.kind,
      status: values.status,
      due_at: fromInput(values.due_at),
      weight_pct: values.weight_pct === "" ? null : Number(values.weight_pct),
    };
    const handlers = {
      onSuccess: (saved: Task) => {
        notify.success(t(task ? "tasks.saved" : "tasks.created"));
        if (!task) onCreated(saved);
        onClose();
      },
      onError: (error: unknown) => applyServerErrors(form, error),
    };
    if (task) update.mutate({ taskId: task.id, changes: body }, handlers);
    else create.mutate(body, handlers);
  };

  return (
    <FormModal
      opened={opened}
      onClose={onClose}
      title={t(task ? "tasks.edit" : "tasks.new")}
      form={form}
      startValues={toValues(task)}
      saving={create.isPending || update.isPending}
      submitLabel={t(task ? "common.save" : "common.create")}
      onSubmit={submit}
    >
      <TextInput
        label={t("tasks.fields.title")}
        required
        maxLength={FieldLimits.TaskCreate.title}
        dir="auto"
        data-autofocus
        {...form.getInputProps("title")}
      />
      <Group grow>
        <Select
          label={t("tasks.fields.kind")}
          data={TASK_KINDS.map((kind) => ({ value: kind, label: t(`tasks.kinds.${kind}`) }))}
          allowDeselect={false}
          {...form.getInputProps("kind")}
        />
        <Select
          label={t("tasks.fields.status")}
          data={TaskStatusValues.map((s) => ({ value: s, label: t(`tasks.statuses.${s}`) }))}
          allowDeselect={false}
          {...form.getInputProps("status")}
        />
      </Group>
      <DateField
        type={DATE_INPUT_TYPE.DATETIME_LOCAL}
        name="due_at"
        label={t("tasks.fields.dueAt")}
        {...form.getInputProps("due_at")}
      />
      <NumberInput
        label={t("tasks.fields.weight")}
        min={WEIGHT_PCT_MIN}
        max={WEIGHT_PCT_MAX}
        allowDecimal={false}
        {...form.getInputProps("weight_pct")}
      />
    </FormModal>
  );
}
