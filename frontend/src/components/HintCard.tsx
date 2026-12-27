/**
 * One exam hint as a card: its kind and moment, the topic, the quoted words and why it matters.
 */
import { Text } from "@mantine/core";
import type { ReactNode } from "react";
import type { RadarHit } from "../api/types";
import { type HintSource, isAskedInClass, isExplicitExam } from "../lib/examHint";
import { dirOf } from "../lib/text";
import { RadarHintTag } from "./RadarHintTag";
import { SpeakerQuote } from "./SpeakerQuote";

interface HintCardProps {
  hint: HintSource & Pick<RadarHit, "topic" | "quote" | "reason">;
  /** Where the hint was said: its timestamp action and, outside the lecture, the lecture. */
  children: ReactNode;
}

/**
 * Render the hint as a list item. An explicit exam mention gets the accent edge, and the reason is
 * left out when a student is quoted, because it credits the lecturer.
 *
 * @param props The hint and where it was said.
 * @returns The card.
 */
export function HintCard({ hint, children }: HintCardProps) {
  return (
    <li className="kh-hint-card" data-explicit={isExplicitExam(hint) || undefined}>
      <div className="kh-hint-card-head">
        <RadarHintTag hint={hint} />
        {children}
      </div>
      <h3 className="kh-hint-card-title" dir={dirOf(hint.topic)}>
        {hint.topic}
      </h3>
      {hint.quote !== "" && (
        <SpeakerQuote speaker={hint.speaker} className="kh-quote-featured">
          {hint.quote}
        </SpeakerQuote>
      )}
      {!isAskedInClass(hint.speaker) && (
        <Text size="sm" className="kh-muted" dir={dirOf(hint.reason)}>
          {hint.reason}
        </Text>
      )}
    </li>
  );
}
