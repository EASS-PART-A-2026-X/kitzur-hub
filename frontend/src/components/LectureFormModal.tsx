/**
 * Edit a lecture's title and date.
 */
import { Button, Group, Modal, Stack, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { FieldLimits } from "../api/generated";
import type { Lecture } from "../api/types";
import { DATE_INPUT_TYPE } from "../config/forms";
import { useUpdateLecture } from "../hooks/useLectures";
import { useNotify } from "../hooks/useNotify";
import { useServerErrors } from "../hooks/useServerErrors";
import { useUnsavedChanges } from "../hooks/useUnsavedChanges";
import { fromInput } from "../lib/dates";
import { DateField } from "./DateField";
import { DiscardChangesDialog } from "./DiscardChangesDialog";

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

  // biome-ignore lint/correctness/useExhaustiveDependencies: only reset on open
  useEffect(() => {
    if (!opened) return;
    form.setInitialValues(initial);
    form.setValues(initial);
    form.resetDirty(initial);
    form.clearErrors();
  }, [opened]);

  const unsaved = useUnsavedChanges(form.isDirty(), onClose, opened);

  /** Save the changes and close on success. */
  const submit = (values: LectureFormValues) =>
    update.mutate(
      { title: values.title, held_on: fromInput(values.held_on) },
      {
        onSuccess: () => {
          notify.success(t("lectures.saved"));
          unsaved.closeClean();
        },
        onError: (error) => applyServerErrors(form, error),
      },
    );

  return (
    <>
      <Modal
        opened={opened}
        onClose={unsaved.requestClose}
        closeOnEscape={!unsaved.confirmOpen}
        closeOnClickOutside={!unsaved.confirmOpen}
        title={t("lectures.edit")}
        centered
      >
        <form onSubmit={form.onSubmit(submit)} noValidate>
          <Stack>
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
              label={t("lectures.fields.heldOn")}
              {...form.getInputProps("held_on")}
            />
            <Group justify="flex-end">
              <Button variant="default" onClick={unsaved.requestClose}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" loading={update.isPending}>
                {t("common.save")}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
      <DiscardChangesDialog
        opened={unsaved.confirmOpen}
        onKeepEditing={unsaved.cancelDiscard}
        onDiscard={unsaved.confirmDiscard}
      />
    </>
  );
}
