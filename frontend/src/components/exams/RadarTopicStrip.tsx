/**
 * The radar's topic weights as filter chips: each topic, its hit count and a weight meter.
 */
import { Progress, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { RadarTopicHint } from "../../api/types";
import { PERCENT } from "../../config/constants";
import { dirOf } from "../../lib/text";

interface RadarTopicStripProps {
  topics: RadarTopicHint[];
  /** The chosen topic, or null when every hit shows. */
  chosen: string | null;
  /** Called with a topic to filter by it, or null to show every hit. */
  onChoose: (topic: string | null) => void;
}

/**
 * Render the "all" chip and one chip per topic, heaviest first (the server's order).
 *
 * @param props The topics, the chosen one and the handler.
 * @returns The strip.
 */
export function RadarTopicStrip({ topics, chosen, onChoose }: RadarTopicStripProps) {
  const { t } = useTranslation();
  return (
    <ul className="kh-radar-topics" aria-label={t("exams.radar.topics")}>
      <li>
        <UnstyledButton
          className="kh-radar-chip"
          aria-pressed={chosen === null}
          onClick={() => onChoose(null)}
        >
          {t("exams.radar.all")}
        </UnstyledButton>
      </li>
      {topics.map((topic) => {
        const active = chosen === topic.topic;
        return (
          <li key={topic.topic}>
            <UnstyledButton
              className="kh-radar-chip"
              aria-pressed={active}
              // A second click on the chosen topic clears the filter.
              onClick={() => onChoose(active ? null : topic.topic)}
            >
              <span className="kh-radar-chip-line">
                <span dir={dirOf(topic.topic)}>{topic.topic}</span>
                <span className="kh-figures kh-muted">
                  {t("exams.radar.hitCount", { count: topic.hit_count })}
                </span>
              </span>
              <Progress
                value={topic.weight * PERCENT}
                size="xs"
                className="kh-radar-meter"
                aria-hidden
              />
            </UnstyledButton>
          </li>
        );
      })}
    </ul>
  );
}
