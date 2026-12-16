/**
 * The loaded radar: topic chips that filter the list of flagged lecture moments.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CourseRadar } from "../../api/types";
import { hitsOfTopic } from "../../lib/radar";
import { RadarHitRow } from "./RadarHitRow";
import { RadarTopicStrip } from "./RadarTopicStrip";

/**
 * Render the topic strip and the hits under the chosen topic.
 *
 * @param props The course and its radar.
 * @returns The board.
 */
export function RadarBoard({ courseId, radar }: { courseId: number; radar: CourseRadar }) {
  const { t } = useTranslation();
  const [topic, setTopic] = useState<string | null>(null);
  return (
    <>
      <RadarTopicStrip topics={radar.topic_weights} chosen={topic} onChoose={setTopic} />
      <ul className="kh-radar-hits" aria-label={t("exams.radar.hits")}>
        {hitsOfTopic(radar.hits, topic).map((hit) => (
          <RadarHitRow key={hit.id} courseId={courseId} hit={hit} />
        ))}
      </ul>
    </>
  );
}
