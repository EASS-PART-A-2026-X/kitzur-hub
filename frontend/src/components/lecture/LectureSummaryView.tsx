/**
 * A lecture's summary as a study sheet: logistics, the overview, one open card per topic, then the
 * glossary, class questions, lecturer notes and a self-check, with a sticky topic map beside them
 * on wide screens and behind a sticky button on narrow ones.
 */
import { useTranslation } from "react-i18next";
import type { LectureSummary } from "../../api/types";
import { useActiveSection } from "../../hooks/useActiveSection";
import { sectionKey } from "../../lib/lectureAnalysis";
import { keyed } from "../../lib/listKeys";
import { dirOf } from "../../lib/text";
import { FormulaText } from "../FormulaText";
import { SummaryAdminBox } from "./summary/SummaryAdminBox";
import { SummaryClassQa } from "./summary/SummaryClassQa";
import { SummaryGlossary } from "./summary/SummaryGlossary";
import { SummaryLecturerNotes } from "./summary/SummaryLecturerNotes";
import { SummaryPanel } from "./summary/SummaryPanel";
import { SummarySectionCard } from "./summary/SummarySectionCard";
import { SummarySelfCheck } from "./summary/SummarySelfCheck";
import { SummaryTopicMap } from "./summary/SummaryTopicMap";
import { SummaryTopicMapBar } from "./summary/SummaryTopicMapBar";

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
  const { sections } = summary;
  const blocks = [
    { title: t("lectureAnalysis.glossary"), items: summary.glossary },
    { title: t("lectureAnalysis.classQa"), items: summary.class_qa },
    { title: t("lectureAnalysis.lecturerNotes"), items: summary.lecturer_notes },
    { title: t("lectureAnalysis.selfCheck"), items: summary.self_check },
  ]
    .filter(({ items }) => items.length > 0)
    .map(({ title }) => title);
  const spy = useActiveSection(sections.length + blocks.length);
  /** Follow one block after the topics. @param title Its title. @returns Its ref, when shown. */
  const follow = (title: string) => {
    const index = blocks.indexOf(title);
    return index < 0 ? undefined : spy.register(sections.length + index);
  };
  const map = { sections, blocks, active: spy.active, onSelect: spy.scrollTo };

  return (
    <section className="kh-sum-layout" aria-label={t("lectureAnalysis.summary")}>
      <div className="kh-sum-grid">
        {sections.length > 0 && <SummaryTopicMapBar {...map} />}
        <div className="kh-sum-main kh-sum">
          <h2 className="kh-la-heading">{t("lectureAnalysis.summary")}</h2>
          <SummaryAdminBox items={summary.admin} />
          <SummaryPanel title={t("lectureAnalysis.overview")}>
            <p className="kh-la-overview" dir={dirOf(summary.overview)}>
              <FormulaText>{summary.overview}</FormulaText>
            </p>
          </SummaryPanel>
          <ol className="kh-sum-cards" aria-label={t("lectureAnalysis.topics")}>
            {keyed(sections, sectionKey).map(({ key, item: section }, index) => (
              <SummarySectionCard
                key={key}
                ref={spy.register(index)}
                section={section}
                number={index + 1}
                onJump={() => onJump(section.segment_index)}
              />
            ))}
          </ol>
          <SummaryGlossary terms={summary.glossary} ref={follow(t("lectureAnalysis.glossary"))} />
          <SummaryClassQa items={summary.class_qa} ref={follow(t("lectureAnalysis.classQa"))} />
          <SummaryLecturerNotes
            groups={summary.lecturer_notes}
            ref={follow(t("lectureAnalysis.lecturerNotes"))}
          />
          <SummarySelfCheck
            items={summary.self_check}
            ref={follow(t("lectureAnalysis.selfCheck"))}
          />
        </div>
        {sections.length > 0 && (
          <aside className="kh-sum-aside">
            <SummaryTopicMap {...map} />
          </aside>
        )}
      </div>
    </section>
  );
}
