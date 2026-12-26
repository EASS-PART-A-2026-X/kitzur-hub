/**
 * A rubric part, graded by the student after submitting (mock exam rule 3): solve on paper,
 * check the question, then read the model solution and tick the rubric points the answer reached.
 */
import { Checkbox, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { PartResult } from "../../api/types";
import { formatPoints } from "../../lib/format";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";

interface RubricCheckProps {
  /** The graded result, which carries the model solution and rubric, or null before checking. */
  result: PartResult | null;
  ticked: string[];
  disabled: boolean;
  /** The reminder shown before the result; the practice one when not given. */
  note?: string;
  onToggle: (itemId: string) => void;
}

/**
 * Before checking, a reminder to solve on paper; after, the model solution and the checklist
 * with its running total (the saved total once the ticks are saved).
 *
 * @param props The result, the student's ticks and the toggle handler.
 * @returns The rubric block.
 */
export function RubricCheck({ result, ticked, disabled, note, onToggle }: RubricCheckProps) {
  const { t } = useTranslation();
  if (!result) {
    return (
      <Text size="sm" className="kh-muted">
        {note ?? t("practice.solveOnPaper")}
      </Text>
    );
  }
  const modelSolution = result.model_solution ?? "";
  const rubric = result.rubric ?? [];
  const total = rubric.reduce((sum, item) => sum + item.points, 0);
  const earned = rubric
    .filter((item) => ticked.includes(item.id))
    .reduce((sum, item) => sum + item.points, 0);
  return (
    <Stack gap="sm">
      <details open className="kh-model-solution">
        <summary>{t("practice.modelSolution")}</summary>
        <Text className="kh-answer kh-pre-wrap" dir={dirOf(modelSolution)}>
          <FormulaText>{modelSolution}</FormulaText>
        </Text>
      </details>
      {!result.answered && (
        <Text size="sm" className="kh-muted">
          {t("practice.rubricHint")}
        </Text>
      )}
      <Stack gap="xs" role="group" aria-label={t("practice.rubric")}>
        {rubric.map((item) => (
          <Checkbox
            key={item.id}
            checked={ticked.includes(item.id)}
            disabled={disabled}
            onChange={() => onToggle(item.id)}
            label={
              <span className="kh-rubric-item">
                <span dir={dirOf(item.text)}>
                  <FormulaText>{item.text}</FormulaText>
                </span>
                <span className="kh-figures kh-muted">
                  {t("practice.points", { points: formatPoints(item.points) })}
                </span>
              </span>
            }
          />
        ))}
      </Stack>
      <Text size="sm" className="kh-figures" aria-live="polite">
        {t("practice.rubricTotal", {
          earned: formatPoints(result.answered ? result.earned : earned),
          total: formatPoints(total),
        })}
      </Text>
    </Stack>
  );
}
