/**
 * The summary's topic map: each topic's number, time and title, then the blocks after the topics,
 * the entry on screen highlighted, a jump to any entry or page end, and a button to ask a question.
 */
import { IconMessageQuestion } from "@tabler/icons-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { SummarySection } from "../../../api/types";
import { ICON_SIZE } from "../../../config/constants";
import { formatClock } from "../../../lib/format";
import { sectionKey } from "../../../lib/lectureAnalysis";
import { keyed } from "../../../lib/listKeys";
import { centerInScroller } from "../../../lib/motion";
import { dirOf } from "../../../lib/text";
import { FormulaText } from "../../FormulaText";
import { LectureScrollButtons } from "../LectureScrollButtons";

interface SummaryTopicMapProps {
  sections: SummarySection[];
  /** Titles of the blocks after the topics, such as the glossary; they continue the indexes. */
  blocks: string[];
  /** Index of the entry the user is reading now. */
  active: number;
  /** Scroll to an entry. */
  onSelect: (index: number) => void;
  /** Open the ask tab; without it the map has no ask button. */
  onAsk?: () => void;
  /** Offer the page's top and bottom jumps; off in the drawer, whose bar already has them. */
  showScrollButtons?: boolean;
}

/**
 * A numbered topic list with a highlight on the current entry; buttons instead of hash links so
 * the app's URL stays untouched. The list scrolls itself to keep the current entry in view.
 * A summary without topics has no map, only the ask and scroll buttons.
 *
 * Developer note: the scroll buttons sit outside the navigation, whose buttons are its entries.
 *
 * @param props The topics, the later blocks, the current index, the select and ask handlers and the scroll
 *   buttons switch.
 * @returns The topic map panel.
 */
export function SummaryTopicMap({
  sections,
  blocks,
  active,
  onSelect,
  onAsk,
  showScrollButtons = true,
}: SummaryTopicMapProps) {
  const { t } = useTranslation();
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const item = list.current?.children.item(active);
    if (list.current && item) centerInScroller(list.current, item);
  }, [active]);

  /** Mark the entry being read. @param index The entry. @returns Its `aria-current`. */
  const current = (index: number) => (index === active ? "location" : undefined);

  const ask = onAsk && (
    <button type="button" className="kh-ask-cta" onClick={onAsk}>
      <IconMessageQuestion size={ICON_SIZE.NAV} aria-hidden />
      <span>{t("lectureAnalysis.tabs.ask")}</span>
    </button>
  );
  const scroll = showScrollButtons && <LectureScrollButtons />;
  if (sections.length === 0) {
    return (
      <div className="kh-topic-map">
        <div className="kh-topic-map-head">
          {ask}
          {scroll}
        </div>
      </div>
    );
  }

  return (
    <div className="kh-topic-map">
      <div className="kh-topic-map-head">
        <p className="kh-topic-map-title">{t("lectureAnalysis.topicMap")}</p>
        {scroll}
      </div>
      <nav className="kh-topic-map-nav" aria-label={t("lectureAnalysis.topicMap")}>
        <ol className="kh-topic-map-list" ref={list}>
          {keyed(sections, sectionKey).map(({ key, item: section }, index) => (
            <li key={key}>
              <button
                type="button"
                className="kh-topic-map-item"
                aria-current={current(index)}
                onClick={() => onSelect(index)}
              >
                <span className="kh-topic-map-mark kh-figures" aria-hidden>
                  {index + 1}
                </span>
                <span className="kh-topic-map-name" dir={dirOf(section.title)}>
                  <FormulaText>{section.title}</FormulaText>
                </span>
                <span className="kh-topic-map-time kh-figures" dir="ltr">
                  {formatClock(section.start_sec)}
                </span>
              </button>
            </li>
          ))}
          {blocks.map((title, offset) => (
            <li key={title}>
              <button
                type="button"
                className="kh-topic-map-item"
                aria-current={current(sections.length + offset)}
                onClick={() => onSelect(sections.length + offset)}
              >
                <span className="kh-topic-map-mark" aria-hidden />
                <span className="kh-topic-map-name">{title}</span>
              </button>
            </li>
          ))}
        </ol>
        {ask}
      </nav>
    </div>
  );
}
