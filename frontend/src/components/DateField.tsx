/**
 * Native date or datetime-local field with the chosen date shown in Hebrew day/month/year format
 * beside it, so the order stays clear regardless of the browser's UI language.
 */
import { TextInput } from "@mantine/core";
import type { ChangeEventHandler, FocusEventHandler, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { DATE_INPUT_TYPE, type DateInputType, ISO_DATE_VALUE_PATTERN } from "../config/forms";
import { formatDateInWords } from "../lib/dates";

interface DateFieldProps {
  type: DateInputType;
  /** The form field's key, so a half-filled value can be reported on it. */
  name: string;
  label: string;
  value?: string;
  onChange: ChangeEventHandler<HTMLInputElement>;
  onFocus?: FocusEventHandler<HTMLInputElement>;
  onBlur?: FocusEventHandler<HTMLInputElement>;
  error?: ReactNode;
}

/**
 * Render a native date or datetime-local input paired with its Hebrew formatted value or format
 * hint beside it.
 *
 * @param props Input type, label, controlled value, handlers and optional error.
 * @returns The date input row.
 */
export function DateField({
  type,
  name,
  label,
  value = "",
  onChange,
  onFocus,
  onBlur,
  error,
}: DateFieldProps) {
  const { t, i18n } = useTranslation();
  const formatted = ISO_DATE_VALUE_PATTERN.test(value)
    ? formatDateInWords(value, i18n.language)
    : null;
  const hint =
    type === DATE_INPUT_TYPE.DATETIME_LOCAL
      ? t("forms.date.dateTimeHint")
      : t("forms.date.formatHint");
  return (
    <div className="kh-date-field">
      <TextInput
        className="kh-date-input"
        type={type}
        name={name}
        lang={i18n.language}
        label={label}
        value={value}
        onChange={onChange}
        onFocus={onFocus}
        onBlur={onBlur}
        error={error}
      />
      <span className="kh-date-preview kh-muted">{formatted ?? hint}</span>
    </div>
  );
}
