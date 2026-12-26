/**
 * Dialog that edits a past exam's year and term.
 */
import { Button, Group, Modal } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useTranslation } from "react-i18next";
import type { ExamTerm, Material } from "../api/types";
import { useServerErrors } from "../hooks/useServerErrors";
import { ExamDateFields } from "./ExamDateFields";

/** The form's values, named as the API fields so 422 errors land on them. */
interface MaterialDateValues {
  exam_year: number | null;
  exam_term: ExamTerm | null;
}

interface MaterialDateModalProps {
  /** The past exam being edited, or null when the dialog is closed. */
  material: Material | null;
  /** A save is running: the dialog stays open until it ends. */
  saving: boolean;
  /** Save the date; `onError` puts a failed save's field errors under the inputs. */
  onSave: (changes: MaterialDateValues, onError: (error: unknown) => void) => void;
  onClose: () => void;
}

/**
 * Edit a past exam's date. Remounted per material (by key), so it starts from its values.
 *
 * @param props The material, save state and handlers.
 * @returns The modal.
 */
export function MaterialDateModal({ material, saving, onSave, onClose }: MaterialDateModalProps) {
  const { t } = useTranslation();
  const applyServerErrors = useServerErrors();
  const form = useForm<MaterialDateValues>({
    initialValues: {
      exam_year: material?.exam_year ?? null,
      exam_term: material?.exam_term ?? null,
    },
  });
  const values = form.getValues();

  /** Close on request, unless a save is running. */
  const requestClose = () => {
    if (!saving) onClose();
  };

  return (
    <Modal
      opened={material !== null}
      onClose={requestClose}
      closeButtonProps={{ disabled: saving }}
      title={t("exams.editDate")}
      centered
    >
      <form
        onSubmit={form.onSubmit((changes) =>
          onSave(changes, (error) => applyServerErrors(form, error)),
        )}
        noValidate
      >
        <ExamDateFields
          value={{ examYear: values.exam_year, examTerm: values.exam_term }}
          errors={{ examYear: form.errors.exam_year, examTerm: form.errors.exam_term }}
          onChange={(date) =>
            form.setValues({ exam_year: date.examYear, exam_term: date.examTerm })
          }
        />
        <Group justify="flex-end" mt="lg">
          <Button variant="default" disabled={saving} onClick={requestClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={saving}>
            {t("common.save")}
          </Button>
        </Group>
      </form>
    </Modal>
  );
}
