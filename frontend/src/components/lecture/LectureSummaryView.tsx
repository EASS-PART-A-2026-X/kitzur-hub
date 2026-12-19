/**
 * A lecture's summary as a study sheet: logistics, the overview, a topic map, one open card per
 * topic, then the glossary, class questions, lecturer notes and a self-check.
 */
import { useTranslation } from "react-i18next";
import type { LectureSummary } from "../../api/types";
import { dirOf } from "../../lib/text";
import { SummaryAdminBox } from "./summary/SummaryAdminBox";
import { SummaryClassQa } from "./summary/SummaryClassQa";
import { SummaryGlossary } from "./summary/SummaryGlossary";
import { SummaryLecturerNotes } from "./summary/SummaryLecturerNotes";
import { SummaryPanel } from "./summary/SummaryPanel";
import { SummarySectionCard } from "./summary/SummarySectionCard";
import { SummarySelfCheck } from "./summary/SummarySelfCheck";
import { SummaryTopicMap } from "./summary/SummaryTopicMap";

interface LectureSummaryViewProps {
  summary: LectureSummary;
  /** Show the transcript words at a block, highlighting a quote when given. */
  onJump: (segmentIndex: number, quote?: string | null) => void;
}

/**
 * The summary in reading order; blocks with no content stay out of the page.
 *
 * @param props The saved summary and the jump handler.
 * @returns The summary section.
 */
export function LectureSummaryView({ summary, onJump }: LectureSummaryViewProps) {
  const { t } = useTranslation();
  return (
    <section className="kh-la-block kh-sum" aria-label={t("lectureAnalysis.summary")}>
      <h2 className="kh-la-heading">{t("lectureAnalysis.summary")}</h2>
      <SummaryAdminBox items={summary.admin} />
      <SummaryPanel title={t("lectureAnalysis.overview")}>
        <p className="kh-la-overview" dir={dirOf(summary.overview)}>
          {summary.overview}
        </p>
      </SummaryPanel>
      {summary.sections.length > 0 && <SummaryTopicMap sections={summary.sections} />}
      <ol className="kh-sum-cards" aria-label={t("lectureAnalysis.topics")}>
        {summary.sections.map((section, index) => (
          <SummarySectionCard
            key={`${section.segment_index}-${section.title}`}
            section={section}
            number={index + 1}
            onJump={() => onJump(section.segment_index)}
          />
        ))}
      </ol>
      <SummaryGlossary terms={summary.glossary} />
      <SummaryClassQa items={summary.class_qa} />
      <SummaryLecturerNotes groups={summary.lecturer_notes} />
      <SummarySelfCheck items={summary.self_check} />
    </section>
  );
}
