/**
 * The changes the generator made to the template, shown above a partial exam.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { ExamWarning } from "../../api/types";
import { dirOf } from "../../lib/text";

/**
 * One line per warning: what changed in Hebrew, then the generator's own detail.
 *
 * @param props The exam's warnings.
 * @returns The banner, or nothing for a complete exam.
 */
export function ExamWarnings({ warnings }: { warnings: ExamWarning[] }) {
  const { t } = useTranslation();
  if (warnings.length === 0) return null;
  return (
    <section className="kh-exam-warnings" aria-label={t("exams.mock.runner.warningsTitle")}>
      <Text fw={600}>{t("exams.mock.runner.warningsTitle")}</Text>
      <ul>
        {warnings.map((warning) => (
          <li key={`${warning.code}-${warning.question_id ?? ""}-${warning.part_id ?? ""}`}>
            <Text size="sm">{t(`exams.mock.runner.warnings.${warning.code}`)}</Text>
            <Text size="sm" className="kh-muted" dir={dirOf(warning.detail)}>
              {warning.detail}
            </Text>
          </li>
        ))}
      </ul>
    </section>
  );
}
