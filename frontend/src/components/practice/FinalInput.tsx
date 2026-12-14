/**
 * A final part's answer box: the student solves on paper and types the result.
 */
import { Stack, Text, TextInput } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { FinalFormat, PartResult } from "../../api/types";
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
}

/**
 * The input with a hint for its format; after grading, the key as the student would type it.
 * A typed answer the server could not read shows why under the input, so a typo can be fixed.
 *
 * @param props The format, the typed value, the result, the error and the change handler.
 * @returns The input block.
 */
export function FinalInput({ format, value, result, error, disabled, onChange }: FinalInputProps) {
  const { t } = useTranslation();
  const key = result?.final_key;
  return (
    <Stack gap="xs">
      <TextInput
        label={t("practice.finalLabel")}
        description={t(`practice.finalHint.${format}`)}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        disabled={disabled}
        dir="auto"
        classNames={{ input: "kh-final-input" }}
        error={error ?? (result && !result.correct ? t("practice.wrong") : undefined)}
      />
      {key && (
        <Text className="kh-answer kh-figures">
          {t("practice.keyIs")}{" "}
          <span dir={dirOf(formatFinalKey(key))} className="kh-mono">
            {formatFinalKey(key)}
          </span>
        </Text>
      )}
    </Stack>
  );
}
