/**
 * A lecture's summary: the overview, one card per topic in lecture order, and the glossary.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { LectureSummary } from "../../api/types";
import { dirOf } from "../../lib/text";
import { SummaryGlossary } from "./summary/SummaryGlossary";
import { SummarySectionCard } from "./summary/SummarySectionCard";

interface LectureSummaryViewProps {
  summary: LectureSummary;
  /** Show the transcript words at a block, highlighting a quote when given. */
  onJump: (segmentIndex: number, quote?: string | null) => void;
}

/**
 * Overview paragraph, topic cards (the first one open) and the lecture's terms.
 *
 * @param props The saved summary and the jump handler.
 * @returns The summary section.
 */
export function LectureSummaryView({ summary, onJump }: LectureSummaryViewProps) {
  const { t } = useTranslation();
  return (
    <section className="kh-la-block" aria-label={t("lectureAnalysis.summary")}>
      <h2 className="kh-la-heading">{t("lectureAnalysis.summary")}</h2>
      <Text className="kh-la-overview" dir={dirOf(summary.overview)}>
        {summary.overview}
      </Text>
      <ol className="kh-sum-cards" aria-label={t("lectureAnalysis.topics")}>
        {summary.sections.map((section, index) => (
          <SummarySectionCard
            key={`${section.segment_index}-${section.title}`}
            section={section}
            initiallyOpen={index === 0}
            onJump={() => onJump(section.segment_index)}
          />
        ))}
      </ol>
      <SummaryGlossary terms={summary.glossary} />
    </section>
  );
}
