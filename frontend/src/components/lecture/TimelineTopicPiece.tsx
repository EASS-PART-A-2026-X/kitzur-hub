/**
 * One topic's stretch of the lecture timeline bar.
 */
import { Box, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { formatClock } from "../../lib/format";
import type { TimelineTopic } from "../../lib/lectureTimeline";

interface TimelineTopicPieceProps {
  topic: TimelineTopic;
  /** Colour slot (0..4) that separates neighbouring topics along the track. */
  tone: number;
  /** The piece that ends the bar has no divider after it. */
  last: boolean;
  /** Jump to the topic; without it the piece is only drawn. */
  onSelect?: (topic: TimelineTopic) => void;
}

/**
 * A piece as wide as its topic is long.
 *
 * Developer note: the button is left out of the Tab order, because a lecture has dozens of topics
 * and they stood between the keyboard user and the tabs. The topic map offers the same jumps.
 *
 * @param props The topic, its colour slot, its place and the select handler.
 * @returns The piece.
 */
export function TimelineTopicPiece({ topic, tone, last, onSelect }: TimelineTopicPieceProps) {
  const { t } = useTranslation();
  const time = formatClock(topic.startSec);
  const shape = {
    className: "kh-lbar-topic",
    "data-tone": tone,
    "data-last": last || undefined,
    ms: `${topic.startPct}%`,
    w: `${topic.widthPct}%`,
  };
  const fill = <span className="kh-lbar-topic-fill" />;
  if (!onSelect) {
    return (
      <Box component="span" aria-hidden {...shape}>
        {fill}
      </Box>
    );
  }
  return (
    <UnstyledButton
      type="button"
      tabIndex={-1}
      aria-label={t("lectureAnalysis.timeline.topicLabel", { title: topic.title, time })}
      title={`${time} · ${topic.title}`}
      onClick={() => onSelect(topic)}
      {...shape}
    >
      {fill}
    </UnstyledButton>
  );
}
