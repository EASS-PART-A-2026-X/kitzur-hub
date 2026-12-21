/**
 * Table of contents for a lecture summary: each topic's time and title, linked to its card.
 */
import { UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { SummarySection } from "../../../api/types";
import { formatClock } from "../../../lib/format";
import { dirOf } from "../../../lib/text";
import { SummaryPanel } from "./SummaryPanel";
import { summarySectionId } from "./sectionId";

/**
 * Scroll a topic card into view.
 *
 * @param number The card's 1-based number.
 */
function scrollToSection(number: number) {
  document.getElementById(summarySectionId(number))?.scrollIntoView({ block: "start" });
}

/**
 * Topic map; buttons instead of hash links so the app's URL stays untouched.
 *
 * @param props The summary sections in lecture order.
 * @returns The map.
 */
export function SummaryTopicMap({ sections }: { sections: SummarySection[] }) {
  const { t } = useTranslation();
  return (
    <SummaryPanel title={t("lectureAnalysis.topicMap")}>
      <ol className="kh-sum-toc">
        {sections.map((section, index) => (
          <li key={`${section.segment_index}-${section.title}`}>
            <UnstyledButton className="kh-sum-toc-item" onClick={() => scrollToSection(index + 1)}>
              <span className="kh-sum-toc-time" dir="ltr">
                {formatClock(section.start_sec)}
              </span>
              <span dir={dirOf(section.title)}>{section.title}</span>
            </UnstyledButton>
          </li>
        ))}
      </ol>
    </SummaryPanel>
  );
}
