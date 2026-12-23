/**
 * A choice part's options. Picking one only marks it; the question is checked as a whole.
 */
import { Button, Stack, VisuallyHidden } from "@mantine/core";
import { IconCheck, IconX } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { PartResult } from "../../api/types";
import { ICON_SIZE } from "../../config/constants";
import { ARIA_ATTR } from "../../config/practice";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";

interface ChoiceInputProps {
  partId: string;
  options: string[];
  chosen: number | null;
  /** The graded result once checked, or null before. */
  result: PartResult | null;
  disabled: boolean;
  onChoose: (index: number) => void;
}

/**
 * The option buttons. After grading the right one is outlined and a wrong pick turns red.
 *
 * @param props Options, the current pick, the result and the pick handler.
 * @returns The options group.
 */
export function ChoiceInput({
  partId,
  options,
  chosen,
  result,
  disabled,
  onChoose,
}: ChoiceInputProps) {
  const { t } = useTranslation();
  return (
    <Stack gap="xs" role="group" aria-label={t("practice.options")} data-choice-part-id={partId}>
      {options.map((option, index) => {
        const isCorrect = result?.correct_index === index;
        const isWrongPick = result !== null && chosen === index && !isCorrect;
        const picked = chosen === index;
        return (
          <Button
            // The backend guarantees distinct options, so the text is a stable key.
            key={`${partId}-${option}`}
            variant="default"
            aria-pressed={picked}
            data-practice-option={ARIA_ATTR.TRUE}
            data-option-index={index}
            className={
              isCorrect
                ? "kh-option-correct"
                : isWrongPick
                  ? "kh-option-wrong"
                  : picked
                    ? "kh-option-picked"
                    : undefined
            }
            justify="flex-start"
            h="auto"
            py="xs"
            disabled={disabled}
            leftSection={
              isCorrect ? (
                <>
                  <IconCheck size={ICON_SIZE.TEXT} aria-hidden />
                  <VisuallyHidden>{t("practice.right")}</VisuallyHidden>
                </>
              ) : isWrongPick ? (
                <>
                  <IconX size={ICON_SIZE.TEXT} aria-hidden />
                  <VisuallyHidden>{t("practice.wrong")}</VisuallyHidden>
                </>
              ) : null
            }
            onClick={() => onChoose(index)}
            classNames={{ label: "kh-wrap-label" }}
          >
            <span dir={dirOf(option)}>
              <FormulaText>{option}</FormulaText>
            </span>
          </Button>
        );
      })}
    </Stack>
  );
}
