/**
 * The summary's topic map: each topic's number, time and title, then the blocks after the topics,
 * the entry on screen highlighted, and a jump to any entry.
 */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { SummarySection } from "../../../api/types";
import { formatClock } from "../../../lib/format";
import { sectionKey } from "../../../lib/lectureAnalysis";
import { keyed } from "../../../lib/listKeys";
import { centerInScroller } from "../../../lib/motion";
import { dirOf } from "../../../lib/text";
import { FormulaText } from "../../FormulaText";

interface SummaryTopicMapProps {
  sections: SummarySection[];
  /** Titles of the blocks after the topics, such as the glossary; they continue the indexes. */
  blocks: string[];
  /** Index of the entry the user is reading now. */
  active: number;
  /** Scroll to an entry. */
  onSelect: (index: number) => void;
}

/**
 * A numbered topic list with a highlight on the current entry; buttons instead of hash links so
 * the app's URL stays untouched. The list scrolls itself to keep the current entry in view.
 *
 * @param props The topics, the later blocks, the current index and the select handler.
 * @returns The topic map navigation.
 */
export function SummaryTopicMap({ sections, blocks, active, onSelect }: SummaryTopicMapProps) {
  const { t } = useTranslation();
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const item = list.current?.children.item(active);
    if (list.current && item) centerInScroller(list.current, item);
  }, [active]);

  /** Mark the entry being read. @param index The entry. @returns Its `aria-current`. */
  const current = (index: number) => (index === active ? "location" : undefined);

  return (
    <nav className="kh-topic-map" aria-label={t("lectureAnalysis.topicMap")}>
      <p className="kh-topic-map-title">{t("lectureAnalysis.topicMap")}</p>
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
    </nav>
  );
}
