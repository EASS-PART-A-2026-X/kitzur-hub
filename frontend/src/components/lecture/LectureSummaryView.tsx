/**
 * A lecture's summary: the overview, one card per topic in lecture order, and the glossary, with
 * a sticky topic map beside them on wide screens.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { LectureSummary } from "../../api/types";
import { useActiveSection } from "../../hooks/useActiveSection";
import { useSummaryProgress } from "../../hooks/useSummaryProgress";
import { sectionKey } from "../../lib/lectureAnalysis";
import { dirOf } from "../../lib/text";
import { SummaryGlossary } from "./summary/SummaryGlossary";
import { SummarySectionCard } from "./summary/SummarySectionCard";
import { SummaryTopicMap } from "./summary/SummaryTopicMap";

interface LectureSummaryViewProps {
  /** The lecture whose read topics are remembered. */
  lectureId: number;
  summary: LectureSummary;
  /** Show the transcript words at a block, highlighting a quote when given. */
  onJump: (segmentIndex: number, quote?: string | null) => void;
}

/**
 * Overview paragraph, topic cards (the first one open), the lecture's terms and the topic map.
 *
 * Developer note: a topic counts as read only when the user opens it (its card or the map), never
 * from scrolling: layout shifts after load move cards through the reading band with no user
 * action, so a scroll-based mark would be set by the page itself.
 *
 * @param props The lecture id, the saved summary and the jump handler.
 * @returns The summary section.
 */
export function LectureSummaryView({ lectureId, summary, onJump }: LectureSummaryViewProps) {
  const { t } = useTranslation();
  const { sections } = summary;
  const progress = useSummaryProgress(lectureId, summary.updated_at);
  const spy = useActiveSection(sections.length);

  /** Open a topic from the map and bring it into view. */
  const select = (index: number) => {
    progress.openTopic(index);
    spy.scrollTo(index);
  };

  return (
    <section className="kh-sum-layout" aria-label={t("lectureAnalysis.summary")}>
      <div className="kh-sum-grid">
        <div className="kh-sum-main">
          <h2 className="kh-la-heading">{t("lectureAnalysis.summary")}</h2>
          <Text className="kh-la-overview" dir={dirOf(summary.overview)}>
            {summary.overview}
          </Text>
          <ol className="kh-sum-cards" aria-label={t("lectureAnalysis.topics")}>
            {sections.map((section, index) => (
              <SummarySectionCard
                key={sectionKey(section)}
                ref={spy.register(index)}
                section={section}
                open={progress.open.has(index)}
                onToggle={() => progress.toggle(index)}
                onJump={() => onJump(section.segment_index)}
              />
            ))}
          </ol>
          <SummaryGlossary terms={summary.glossary} />
        </div>
        {sections.length > 0 && (
          <aside className="kh-sum-aside">
            <SummaryTopicMap
              sections={sections}
              active={spy.active}
              read={progress.read}
              onSelect={select}
            />
          </aside>
        )}
      </div>
    </section>
  );
}
