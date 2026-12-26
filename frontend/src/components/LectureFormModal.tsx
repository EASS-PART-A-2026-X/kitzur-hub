/**
 * Edit a lecture's title and date.
 */
import { TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useTranslation } from "react-i18next";
import { FieldLimits } from "../api/generated";
import type { Lecture } from "../api/types";
import { DATE_INPUT_TYPE } from "../config/forms";
import { useUpdateLecture } from "../hooks/useLectures";
import { useNotify } from "../hooks/useNotify";
import { useServerErrors } from "../hooks/useServerErrors";
import { fromInput } from "../lib/dates";
import { DateField } from "./DateField";
import { FormModal } from "./FormModal";

interface LectureFormModalProps {
  /** The lecture list and the lecture page both open it, so it needs only these fields. */
  lecture: Pick<Lecture, "id" | "title" | "held_on">;
  opened: boolean;
  onClose: () => void;
}

interface LectureFormValues {
  title: string;
  held_on: string;
}

/**
 * Lecture metadata form. The transcript itself is read-only by design.
 *
 * @param props The lecture and modal state.
 * @returns The modal.
 */
export function LectureFormModal({ lecture, opened, onClose }: LectureFormModalProps) {
  const { t } = useTranslation();
  const notify = useNotify();
  const applyServerErrors = useServerErrors();
  const update = useUpdateLecture(lecture.id);
  const initial = { title: lecture.title, held_on: lecture.held_on ?? "" };
  const form = useForm<LectureFormValues>({
    initialValues: initial,
    validate: { title: (value) => (value.trim() ? null : t("validation.missing")) },
  });

  /** Save the changes and close on success. */
  const submit = (values: LectureFormValues) =>
    update.mutate(
      { title: values.title, held_on: fromInput(values.held_on) },
      {
        onSuccess: () => {
          notify.success(t("lectures.saved"));
          onClose();
        },
        onError: (error) => applyServerErrors(form, error),
      },
    );

  return (
    <FormModal
      opened={opened}
      onClose={onClose}
      title={t("lectures.edit")}
      form={form}
      startValues={initial}
      saving={update.isPending}
      submitLabel={t("common.save")}
      onSubmit={submit}
    >
      <TextInput
        label={t("lectures.fields.title")}
        required
        maxLength={FieldLimits.LectureUpdate.title}
        dir="auto"
        data-autofocus
        {...form.getInputProps("title")}
      />
      <DateField
        type={DATE_INPUT_TYPE.DATE}
        name="held_on"
        label={t("lectures.fields.heldOn")}
        {...form.getInputProps("held_on")}
      />
    </FormModal>
  );
}
