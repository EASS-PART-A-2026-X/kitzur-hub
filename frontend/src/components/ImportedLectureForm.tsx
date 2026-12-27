/**
 * Title and date of a lecture that was just imported, editable in its upload row: a file name
 * rarely says what the lecture was about.
 */
import { Button, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { type FormEvent, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { FieldLimits } from "../api/generated";
import type { Lecture } from "../api/types";
import { DATE_INPUT_TYPE } from "../config/forms";
import { useUpdateLecture } from "../hooks/useLectures";
import { useNotify } from "../hooks/useNotify";
import { fromInput } from "../lib/dates";
import { halfFilledFields } from "../lib/formFields";
import { DateField } from "./DateField";

/** The date field's key and input name. */
const DATE_FIELD = "held_on";

interface ImportedLectureFormProps {
  lecture: Lecture;
  /** Receives the lecture as saved. */
  onSaved: (lecture: Lecture) => void;
  /** Told whether the form holds unsaved input, and that it does not once it is gone. */
  onDirtyChange?: (lectureId: number, dirty: boolean) => void;
}

/**
 * Render the two fields with one save button, enabled once something changed.
 *
 * @param props The imported lecture and what to do on save and on unsaved input.
 * @returns The form.
 */
export function ImportedLectureForm({ lecture, onSaved, onDirtyChange }: ImportedLectureFormProps) {
  const { t } = useTranslation();
  const notify = useNotify();
  const update = useUpdateLecture(lecture.id);
  const form = useForm({
    initialValues: { title: lecture.title, held_on: lecture.held_on ?? "" },
    validate: { title: (value) => (value.trim() ? null : t("validation.missing")) },
  });
  const dirty = form.isDirty();

  useEffect(() => {
    onDirtyChange?.(lecture.id, dirty);
    return () => onDirtyChange?.(lecture.id, false);
  }, [lecture.id, dirty, onDirtyChange]);

  /** Save both fields, unless the date is only half typed: it would be saved as no date. */
  const submit = (event: FormEvent<HTMLFormElement>) => {
    if (halfFilledFields(event.currentTarget).includes(DATE_FIELD)) {
      event.preventDefault();
      form.setFieldError(DATE_FIELD, t("forms.date.incomplete"));
      return;
    }
    form.onSubmit((values) =>
      update.mutate(
        { title: values.title, held_on: fromInput(values.held_on) },
        {
          onSuccess: (saved) => {
            const shown = { title: saved.title, held_on: saved.held_on ?? "" };
            form.setValues(shown);
            form.resetDirty(shown);
            notify.success(t("lectures.saved"));
            onSaved(saved);
          },
          onError: notify.error,
        },
      ),
    )(event);
  };

  return (
    <form
      className="kh-imported-form"
      aria-label={t("lectures.details.formLabel", { title: lecture.title })}
      onSubmit={submit}
      noValidate
    >
      <TextInput
        className="kh-imported-title"
        label={t("lectures.fields.title")}
        maxLength={FieldLimits.LectureUpdate.title}
        dir="auto"
        {...form.getInputProps("title")}
      />
      <DateField
        type={DATE_INPUT_TYPE.DATE}
        name={DATE_FIELD}
        label={t("lectures.fields.heldOn")}
        {...form.getInputProps(DATE_FIELD)}
      />
      <Button type="submit" variant="default" disabled={!dirty} loading={update.isPending}>
        {t("lectures.details.save")}
      </Button>
    </form>
  );
}
