/**
 * Invitation to analyze a lecture that has no analysis yet.
 */
import { Button, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";

interface AnalyzeCtaProps {
  /** Start the analysis. */
  onAnalyze: () => void;
  /** The start request is on its way. */
  starting: boolean;
}

/**
 * A calm banner: what an analysis gives, and the button that starts one.
 *
 * @param props The start handler and whether a start is pending.
 * @returns The banner.
 */
export function AnalyzeCta({ onAnalyze, starting }: AnalyzeCtaProps) {
  const { t } = useTranslation();
  return (
    <section className="kh-la-cta" aria-label={t("lectureAnalysis.ctaTitle")}>
      <div>
        <Text fw={600}>{t("lectureAnalysis.ctaTitle")}</Text>
        <Text size="sm" className="kh-muted">
          {t("lectureAnalysis.ctaBody")}
        </Text>
      </div>
      <Button onClick={onAnalyze} loading={starting}>
        {t("lectureAnalysis.analyze")}
      </Button>
    </section>
  );
}
