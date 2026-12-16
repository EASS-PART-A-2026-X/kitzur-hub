/**
 * A lecture's summary: the overview and its timeline of sections.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { LectureSummary } from "../../api/types";
import { dirOf } from "../../lib/text";
import { TimestampJump } from "./TimestampJump";

interface LectureSummaryViewProps {
  summary: LectureSummary;
  /** Open the transcript at a block. */
  onJump: (segmentIndex: number) => void;
}

/**
 * Overview paragraph, then each section in lecture order: when it starts, its title, its
 * bullets and the lecturer's own words it rests on.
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
      <h3 className="kh-la-subheading">{t("lectureAnalysis.timeline")}</h3>
      <ol className="kh-la-list">
        {summary.sections.map((section) => (
          <li key={`${section.segment_index}-${section.title}`} className="kh-la-item">
            <div className="kh-la-item-head">
              <TimestampJump
                seconds={section.start_sec}
                onJump={() => onJump(section.segment_index)}
              />
              <h4 className="kh-la-item-title" dir={dirOf(section.title)}>
                {section.title}
              </h4>
            </div>
            <ul className="kh-la-bullets">
              {section.bullets.map((bullet) => (
                <li key={bullet} dir={dirOf(bullet)}>
                  {bullet}
                </li>
              ))}
            </ul>
            <blockquote className="kh-quote kh-la-quote" dir={dirOf(section.quote)}>
              {section.quote}
            </blockquote>
          </li>
        ))}
      </ol>
    </section>
  );
}
