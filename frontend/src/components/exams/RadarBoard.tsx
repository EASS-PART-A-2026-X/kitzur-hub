/**
 * The loaded radar: filters by kind of hint and by topic above the flagged lecture moments.
 */
import { Button, Text } from "@mantine/core";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { CourseRadar } from "../../api/types";
import { useChoices } from "../../hooks/useChoices";
import { countHintCategories, hintsOfCategories } from "../../lib/examHint";
import { hitsOfTopics } from "../../lib/radar";
import { HintFilterBar } from "../HintFilterBar";
import { RadarHitRow } from "./RadarHitRow";
import { RadarTopicStrip } from "./RadarTopicStrip";

/**
 * Render the filters and the hits that match them: any chosen topic, and any chosen kind.
 *
 * @param props The course and its radar.
 * @returns The board.
 */
export function RadarBoard({ courseId, radar }: { courseId: number; radar: CourseRadar }) {
  const { t } = useTranslation();
  const { hits, topic_weights: weights } = radar;
  const allRef = useRef<HTMLButtonElement>(null);
  const kinds = countHintCategories(hits);
  const kindChoices = useChoices(kinds.map(({ category }) => category));
  const topicChoices = useChoices(weights.map(({ topic }) => topic));
  const shown = hintsOfCategories(hitsOfTopics(hits, topicChoices.chosen), kindChoices.chosen);

  /** Show every hit again. */
  const clear = () => {
    kindChoices.clear();
    topicChoices.clear();
    allRef.current?.focus();
  };

  return (
    <>
      <HintFilterBar
        kinds={kinds}
        chosen={kindChoices.chosen}
        onToggle={kindChoices.toggle}
        filtered={kindChoices.chosen.length > 0 || topicChoices.chosen.length > 0}
        shown={shown.length}
        total={hits.length}
        onClear={clear}
        allRef={allRef}
      />
      <RadarTopicStrip
        topics={weights}
        hits={hits}
        chosen={topicChoices.chosen}
        onToggle={topicChoices.toggle}
      />
      {shown.length === 0 ? (
        <div className="kh-hint-empty">
          <Text>{t("exams.radar.noMatch")}</Text>
          <Button variant="default" onClick={clear}>
            {t("exams.radar.showAll")}
          </Button>
        </div>
      ) : (
        <ul className="kh-hint-grid" aria-label={t("exams.radar.hits")}>
          {shown.map((hit) => (
            <RadarHitRow key={hit.id} courseId={courseId} hit={hit} />
          ))}
        </ul>
      )}
    </>
  );
}
