/**
 * The summary's sticky topic map: each topic's number, time and title, the topic on screen
 * highlighted, and a jump to any topic.
 */
import { useTranslation } from "react-i18next";
import type { SummarySection } from "../../../api/types";
import { formatClock } from "../../../lib/format";
import { sectionKey } from "../../../lib/lectureAnalysis";
import { keyed } from "../../../lib/listKeys";
import { dirOf } from "../../../lib/text";
import { FormulaText } from "../../FormulaText";

interface SummaryTopicMapProps {
  sections: SummarySection[];
  /** Index of the topic the user is reading now. */
  active: number;
  /** Scroll to a topic. */
  onSelect: (index: number) => void;
}

/**
 * A numbered topic list with a highlight on the current topic; buttons instead of hash links so
 * the app's URL stays untouched.
 *
 * @param props The topics, the current index and the select handler.
 * @returns The topic map navigation.
 */
export function SummaryTopicMap({ sections, active, onSelect }: SummaryTopicMapProps) {
  const { t } = useTranslation();
  return (
    <nav className="kh-topic-map" aria-label={t("lectureAnalysis.topicMap")}>
      <p className="kh-topic-map-title">{t("lectureAnalysis.topicMap")}</p>
      <ol className="kh-topic-map-list">
        {keyed(sections, sectionKey).map(({ key, item: section }, index) => (
          <li key={key}>
            <button
              type="button"
              className="kh-topic-map-item"
              aria-current={index === active ? "location" : undefined}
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
      </ol>
    </nav>
  );
}
