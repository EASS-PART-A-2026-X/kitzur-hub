/**
 * A final part's answer box: the student solves on paper and types the result. After grading,
 * replaces the disabled field with a readable summary in normal text colour.
 */
import { Text, TextInput } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { FINAL_FORMAT } from "../../api/generated";
import type { FinalFormat, PartResult } from "../../api/types";
import { ANSWER_PAIR_SEPARATOR, ARIA_ATTR, TEXT_DIR } from "../../config/practice";
import { formatFinalKey } from "../../lib/practice";
import { dirOf } from "../../lib/text";

interface FinalInputProps {
  format: FinalFormat;
  value: string;
  /** The graded result once checked, or null before. */
  result: PartResult | null;
  /** Why the server could not read the typed answer, or null. */
  error: string | null;
  disabled: boolean;
  onChange: (value: string) => void;
  /** Called when the student leaves the field. */
  onBlur?: () => void;
}

/**
 * Pick the display direction for a graded final answer: sequences always read left to right.
 *
 * @param format The part's final answer format.
 * @param text The displayed value.
 * @returns "ltr" or "rtl".
 */
function finalAnswerDir(format: FinalFormat, text: string): "ltr" | "rtl" {
  return format === FINAL_FORMAT.SEQUENCE ? TEXT_DIR.LTR : dirOf(text);
}

/**
 * Before grading, an input with a format hint; after grading, a high-contrast text line showing
 * the student's answer and (only when wrong) the correct answer, without repeating "wrong".
 *
 * @param props The format, the typed value, the result, the error and the change handler.
 * @returns The input or graded summary block.
 */
export function FinalInput({
  format,
  value,
  result,
  error,
  disabled,
  onChange,
  onBlur,
}: FinalInputProps) {
  const { t } = useTranslation();

  if (result) {
    const typed = value.trim();
    const keyText = result.final_key ? formatFinalKey(result.final_key) : "";
    if (result.correct) {
      const shown = typed || keyText;
      if (!shown) return null;
      return (
        <Text className="kh-answer kh-final-graded">
          {t("practice.finalYours")}{" "}
          <span dir={finalAnswerDir(format, shown)} className="kh-mono kh-final-value">
            {shown}
          </span>
        </Text>
      );
    }
    if (!typed && !keyText) return null;
    return (
      <Text className="kh-answer kh-final-graded">
        {typed && (
          <>
            {t("practice.finalYours")}{" "}
            <span dir={finalAnswerDir(format, typed)} className="kh-mono kh-final-value">
              {typed}
            </span>
          </>
        )}
        {typed && keyText ? ANSWER_PAIR_SEPARATOR : null}
        {keyText && (
          <>
            {t("practice.finalCorrect")}{" "}
            <span dir={finalAnswerDir(format, keyText)} className="kh-mono kh-final-value">
              {keyText}
            </span>
          </>
        )}
      </Text>
    );
  }

  return (
    <TextInput
      label={t("practice.finalLabel")}
      description={t(`practice.finalHint.${format}`)}
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
      onBlur={onBlur}
      disabled={disabled}
      dir="auto"
      data-practice-answer={ARIA_ATTR.TRUE}
      classNames={{ input: "kh-final-input" }}
      error={error ?? undefined}
    />
  );
}
