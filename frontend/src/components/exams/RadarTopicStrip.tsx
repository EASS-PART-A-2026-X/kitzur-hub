/**
 * The radar's topic weights as a grid of boxes: each topic, its hit count and a weight meter.
 */
import { Progress, UnstyledButton, VisuallyHidden } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { CourseRadarHit, RadarTopicHint } from "../../api/types";
import { ICON_SIZE, PERCENT } from "../../config/constants";
import { HINT_CATEGORY, isExplicitExam } from "../../lib/examHint";
import { hitsOfTopics } from "../../lib/radar";
import { dirOf } from "../../lib/text";
import { HintCount } from "../HintCount";

interface RadarTopicStripProps {
  topics: readonly RadarTopicHint[];
  /** Every hit of the course, to mark the topics the lecturer said will be on the exam. */
  hits: readonly CourseRadarHit[];
  /** The chosen topics; none means every topic shows. */
  chosen: readonly string[];
  /** Called with a topic to choose it, or to drop it when it is chosen. */
  onToggle: (topic: string) => void;
}

/**
 * Render one selectable box per topic, heaviest first (the server's order).
 *
 * @param props The topics, the hits, the chosen topics and the handler.
 * @returns The titled grid.
 */
export function RadarTopicStrip({ topics, hits, chosen, onToggle }: RadarTopicStripProps) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <div className="kh-topic-boxes">
      <span id={titleId} className="kh-topic-boxes-title">
        {t("exams.radar.topics")}
      </span>
      <ul className="kh-topic-grid" aria-labelledby={titleId}>
        {topics.map(({ topic, hit_count, weight }) => (
          <li key={topic}>
            <UnstyledButton
              className="kh-topic-box"
              aria-pressed={chosen.includes(topic)}
              onClick={() => onToggle(topic)}
            >
              <span className="kh-topic-box-line">
                <span className="kh-topic-box-check" aria-hidden>
                  <IconCheck size={ICON_SIZE.MENU} />
                </span>
                <span className="kh-topic-box-title" dir={dirOf(topic)}>
                  {topic}
                </span>
                {hitsOfTopics(hits, [topic]).some(isExplicitExam) && (
                  <>
                    <span className="kh-hint-dot" aria-hidden />{" "}
                    <VisuallyHidden>
                      {t(`exams.radar.signals.${HINT_CATEGORY.EXPLICIT_EXAM}`)}
                    </VisuallyHidden>
                  </>
                )}
                <HintCount count={hit_count} />
              </span>
              <Progress value={weight * PERCENT} size="xs" aria-hidden />
            </UnstyledButton>
          </li>
        ))}
      </ul>
    </div>
  );
}
