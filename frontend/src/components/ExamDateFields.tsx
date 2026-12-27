/**
 * A past exam's optional year and term inputs, shared by the upload form and the edit dialog.
 */
import { Group, NumberInput, Select } from "@mantine/core";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { ExamTermValues } from "../api/generated";
import type { ExamTerm } from "../api/types";
import { EXAM_YEAR_MAX, EXAM_YEAR_MIN } from "../config/exams";
import { isExamTerm } from "../lib/guards";
import { isExamYearValid } from "../lib/numbers";

/** A past exam's date: both parts optional. */
export interface ExamDate {
  examYear: number | null;
  examTerm: ExamTerm | null;
}

interface ExamDateFieldsProps {
  value: ExamDate;
  /** Messages shown under the inputs, such as the server's 422 field errors. */
  errors?: { examYear?: ReactNode; examTerm?: ReactNode };
  onChange: (value: ExamDate) => void;
}

/**
 * Year and term of a past exam, so the newest exam can weigh most.
 *
 * @param props The current date, optional field errors and the change handler.
 * @returns The two inputs side by side.
 */
export function ExamDateFields({ value, errors, onChange }: ExamDateFieldsProps) {
  const { t } = useTranslation();
  const [typing, setTyping] = useState(false);
  // A half-typed year ("20") is not a mistake yet, so the range is reported once the field is left.
  const rangeError =
    !typing && !isExamYearValid(value.examYear)
      ? t("forms.number.year", { min: EXAM_YEAR_MIN, max: EXAM_YEAR_MAX })
      : null;
  return (
    <Group gap="sm" align="flex-start">
      <NumberInput
        label={t("exams.examYear")}
        dir="auto"
        min={EXAM_YEAR_MIN}
        max={EXAM_YEAR_MAX}
        allowDecimal={false}
        allowNegative={false}
        error={rangeError ?? errors?.examYear}
        onFocus={() => setTyping(true)}
        onBlur={() => setTyping(false)}
        value={value.examYear ?? ""}
        onChange={(year) => onChange({ ...value, examYear: year === "" ? null : Number(year) })}
      />
      <Select
        label={t("exams.examTerm")}
        clearable
        error={errors?.examTerm}
        value={value.examTerm}
        data={ExamTermValues.map((term) => ({ value: term, label: t(`exams.terms.${term}`) }))}
        onChange={(term) => onChange({ ...value, examTerm: isExamTerm(term) ? term : null })}
      />
    </Group>
  );
}
