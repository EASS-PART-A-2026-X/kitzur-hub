/**
 * One line of course practice totals, shared by the setup and the exercise builder.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { PracticeSummary } from "../../api/types";
import { PERCENT } from "../../config/constants";

/**
 * Say how much of the course was practiced and how well, or how many questions wait.
 *
 * @param props The course totals.
 * @returns The summary line.
 */
export function PracticeSummaryLine({ summary }: { summary: PracticeSummary }) {
  const { t } = useTranslation();
  return (
    <Text size="lg">
      {summary.attempted_questions > 0 && summary.accuracy != null
        ? t("practice.summary", {
            attempted: summary.attempted_questions,
            total: summary.questions,
            accuracy: Math.round(summary.accuracy * PERCENT),
          })
        : t("practice.summaryFresh", { count: summary.questions })}
    </Text>
  );
}
