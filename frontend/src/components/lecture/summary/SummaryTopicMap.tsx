/**
 * The summary's sticky topic map: reading progress, the topic on screen and a jump to any topic.
 */
import { Progress, VisuallyHidden } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { SummarySection } from "../../../api/types";
import { ICON_SIZE } from "../../../config/constants";
import { sectionKey } from "../../../lib/lectureAnalysis";
import { dirOf } from "../../../lib/text";

/** Progress bars measure in percent. */
const FULL_PERCENT = 100;

interface SummaryTopicMapProps {
  sections: SummarySection[];
  /** Index of the topic the user is reading now. */
  active: number;
  /** Positions of the topics read on this device. */
  read: ReadonlySet<number>;
  /** Open a topic and scroll to it. */
  onSelect: (index: number) => void;
}

/**
 * A numbered topic list with a check on read topics and a highlight on the current one.
 *
 * @param props The topics, the current index, the read positions and the select handler.
 * @returns The topic map navigation.
 */
export function SummaryTopicMap({ sections, active, read, onSelect }: SummaryTopicMapProps) {
  const { t } = useTranslation();
  const readCount = read.size;
  const progressText = t("lectureAnalysis.topicMap.progress", {
    read: readCount,
    total: sections.length,
  });
  return (
    <nav className="kh-topic-map" aria-label={t("lectureAnalysis.topicMap.title")}>
      <p className="kh-topic-map-title">{t("lectureAnalysis.topicMap.title")}</p>
      <Progress
        value={sections.length > 0 ? (readCount / sections.length) * FULL_PERCENT : 0}
        size="sm"
        aria-label={progressText}
      />
      <p className="kh-topic-map-count">{progressText}</p>
      <ol className="kh-topic-map-list">
        {sections.map((section, index) => {
          const done = read.has(index);
          return (
            <li key={sectionKey(section)}>
              <button
                type="button"
                className="kh-topic-map-item"
                aria-current={index === active ? "location" : undefined}
                data-read={done}
                onClick={() => onSelect(index)}
              >
                <span className="kh-topic-map-mark kh-figures" aria-hidden>
                  {done ? <IconCheck size={ICON_SIZE.MENU} /> : index + 1}
                </span>
                <span className="kh-topic-map-name" dir={dirOf(section.title)}>
                  {section.title}
                </span>
                {done && <VisuallyHidden>{t("lectureAnalysis.topicMap.read")}</VisuallyHidden>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
