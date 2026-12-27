/**
 * Dialog that edits a past exam's year and term.
 */
import { useForm } from "@mantine/form";
import { useTranslation } from "react-i18next";
import type { ExamTerm, Material } from "../api/types";
import { EXAM_YEAR_MAX, EXAM_YEAR_MIN } from "../config/exams";
import { useServerErrors } from "../hooks/useServerErrors";
import { isExamYearValid } from "../lib/numbers";
import { ExamDateFields } from "./ExamDateFields";
import { FormModal } from "./FormModal";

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
 * @returns The dialog, which asks before dropping a changed date.
 */
export function MaterialDateModal({ material, saving, onSave, onClose }: MaterialDateModalProps) {
  const { t } = useTranslation();
  const applyServerErrors = useServerErrors();
  const startValues: MaterialDateValues = {
    exam_year: material?.exam_year ?? null,
    exam_term: material?.exam_term ?? null,
  };
  const form = useForm<MaterialDateValues>({
    initialValues: startValues,
    validate: {
      exam_year: (year) =>
        isExamYearValid(year)
          ? null
          : t("forms.number.year", { min: EXAM_YEAR_MIN, max: EXAM_YEAR_MAX }),
    },
  });
  const values = form.getValues();

  return (
    <FormModal
      opened={material !== null}
      onClose={onClose}
      title={t("exams.editDate")}
      form={form}
      startValues={startValues}
      saving={saving}
      submitLabel={t("common.save")}
      onSubmit={(changes) => onSave(changes, (error) => applyServerErrors(form, error))}
    >
      <ExamDateFields
        value={{ examYear: values.exam_year, examTerm: values.exam_term }}
        errors={{ examYear: form.errors.exam_year, examTerm: form.errors.exam_term }}
        onChange={(date) => form.setValues({ exam_year: date.examYear, exam_term: date.examTerm })}
      />
    </FormModal>
  );
}
