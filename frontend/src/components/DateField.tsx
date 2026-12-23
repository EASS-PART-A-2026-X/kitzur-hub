/**
 * Native date or datetime-local field with the chosen date shown in Hebrew day/month/year format
 * beside it, so the order stays clear regardless of the browser's UI language.
 */
import { TextInput } from "@mantine/core";
import type { ChangeEventHandler, FocusEventHandler, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { DATE_INPUT_TYPE, type DateInputType, ISO_DATE_VALUE_PATTERN } from "../config/forms";

/** Length of an ISO date prefix "YYYY-MM-DD" without a time part. */
const ISO_DATE_LENGTH = 10;

/** Length of an ISO datetime prefix "YYYY-MM-DDTHH:mm" without seconds. */
const ISO_MINUTES_LENGTH = 16;

interface DateFieldProps {
  type: DateInputType;
  label: string;
  value?: string;
  onChange: ChangeEventHandler<HTMLInputElement>;
  onFocus?: FocusEventHandler<HTMLInputElement>;
  onBlur?: FocusEventHandler<HTMLInputElement>;
  error?: ReactNode;
}

/**
 * Format a native ISO date or datetime-local value in long Hebrew day/month/year format.
 *
 * @param value Raw input value ("YYYY-MM-DD" or "YYYY-MM-DDTHH:mm[:ss]").
 * @param language Active UI language code.
 * @returns Formatted date string, or null when empty or invalid.
 */
function formatChosenDate(value: string, language: string): string | null {
  if (!ISO_DATE_VALUE_PATTERN.test(value)) return null;
  const hasTime = value.length > ISO_DATE_LENGTH;
  const iso = hasTime
    ? value.length === ISO_MINUTES_LENGTH
      ? `${value}:00Z`
      : `${value}Z`
    : `${value}T00:00:00Z`;
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return null;
  return new Intl.DateTimeFormat(language, {
    timeZone: "UTC",
    dateStyle: "long",
    ...(hasTime ? { timeStyle: "short" } : {}),
  }).format(instant);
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
  label,
  value = "",
  onChange,
  onFocus,
  onBlur,
  error,
}: DateFieldProps) {
  const { t, i18n } = useTranslation();
  const formatted = formatChosenDate(value, i18n.language);
  const hint =
    type === DATE_INPUT_TYPE.DATETIME_LOCAL
      ? t("forms.date.dateTimeHint")
      : t("forms.date.formatHint");
  return (
    <div className="kh-date-field">
      <TextInput
        className="kh-date-input"
        type={type}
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
