/**
 * Invitation to summarize a lecture that has no analysis yet.
 */
import { Button, Text, Title } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { BrandMark } from "../BrandMark";

interface AnalyzeCtaProps {
  /** Start the analysis. */
  onAnalyze: () => void;
  /** The start request is on its way. */
  starting: boolean;
}

/**
 * A centered hero card: what a summary gives, and the big button that starts one.
 *
 * @param props The start handler and whether a start is pending.
 * @returns The hero card.
 */
export function AnalyzeCta({ onAnalyze, starting }: AnalyzeCtaProps) {
  const { t } = useTranslation();
  return (
    <section className="kh-la-hero-cta" aria-label={t("lectureAnalysis.ctaTitle")}>
      <BrandMark />
      <Title order={2}>{t("lectureAnalysis.ctaTitle")}</Title>
      <Text className="kh-muted">{t("lectureAnalysis.ctaBody")}</Text>
      <Button size="lg" onClick={onAnalyze} loading={starting}>
        {t("lectureAnalysis.summarizeHero")}
      </Button>
    </section>
  );
}
