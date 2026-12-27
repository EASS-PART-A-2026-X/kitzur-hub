/**
 * A lecture's exam radar: the moments the lecture hinted at the exam as cards, with each quote
 * shown directly in the speaker's voice (serif for the lecturer only).
 */
import { Text } from "@mantine/core";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { SPEAKER_ROLE } from "../../api/generated";
import type { RadarHit, Segment } from "../../api/types";
import { useChoices } from "../../hooks/useChoices";
import { countHintCategories, hintsOfCategories } from "../../lib/examHint";
import { HintCard } from "../HintCard";
import { HintCount } from "../HintCount";
import { HintFilterBar } from "../HintFilterBar";
import { TimestampJump } from "./TimestampJump";

interface LectureRadarListProps {
  hits: RadarHit[];
  /** Transcript blocks, used to look up who spoke each hint's quote. */
  segments: readonly Segment[];
  /** Show the transcript words at a block, highlighting a quote when given. */
  onJump: (segmentIndex: number, quote?: string | null) => void;
}

/**
 * "This will be on the exam": a card per hit with its signal, timestamp, topic, direct quote and
 * why it matters. A lecture with more than one kind of hint can be filtered by kind, and one
 * without hints says so on a single line.
 *
 * @param props The lecture's radar hits, transcript segments and the jump handler.
 * @returns The radar section.
 */
export function LectureRadarList({ hits, segments, onJump }: LectureRadarListProps) {
  const { t } = useTranslation();
  const allRef = useRef<HTMLButtonElement>(null);
  const hints = hits.map((hit) => ({
    ...hit,
    speaker: segments[hit.segment_index]?.speaker ?? SPEAKER_ROLE.UNKNOWN,
  }));
  const kinds = countHintCategories(hints);
  const { chosen, toggle, clear } = useChoices(kinds.map(({ category }) => category));
  const shown = hintsOfCategories(hints, chosen);

  /** Show every hint again. */
  const showAll = () => {
    clear();
    allRef.current?.focus();
  };

  if (hits.length === 0) {
    return (
      <section className="kh-la-panel kh-la-radar-empty" aria-label={t("lectureAnalysis.radar")}>
        <h2 className="kh-la-heading">{t("lectureAnalysis.radar")}</h2>
        <Text className="kh-muted">{t("lectureAnalysis.radarEmpty")}</Text>
      </section>
    );
  }

  return (
    <section className="kh-la-panel kh-la-radar" aria-label={t("lectureAnalysis.radar")}>
      <div className="kh-hint-head">
        <h2 className="kh-la-heading">{t("lectureAnalysis.radar")}</h2>
        <HintCount count={hits.length} />
        {kinds.length > 1 && (
          <HintFilterBar
            kinds={kinds}
            chosen={chosen}
            onToggle={toggle}
            filtered={chosen.length > 0}
            shown={shown.length}
            total={hits.length}
            onClear={showAll}
            allRef={allRef}
          />
        )}
      </div>
      <ol className="kh-hint-grid">
        {shown.map((hint) => (
          <HintCard key={hint.id} hint={hint}>
            <TimestampJump
              seconds={hint.start_sec}
              onJump={() => onJump(hint.segment_index, hint.quote)}
            />
          </HintCard>
        ))}
      </ol>
    </section>
  );
}
