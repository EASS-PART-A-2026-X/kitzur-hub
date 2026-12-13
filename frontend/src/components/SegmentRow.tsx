/**
 * One row of a lecture transcript.
 */
import { Highlight } from "@mantine/core";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import type { Segment } from "../api/types";
import { DEFAULT_SPEAKER } from "../config/constants";
import { formatClock } from "../lib/format";
import { dirOf } from "../lib/text";

interface SegmentRowProps {
  segment: Segment;
  /** Active search term to mark. */
  highlight: string;
  /** True for the row a deep link points at. */
  linked: boolean;
  /** Element ref, set on the linked row so it can be scrolled into view. */
  ref?: Ref<HTMLLIElement>;
}

/**
 * One transcript row: start time, then the text with search matches marked. Only voices other
 * than the lecturer are named, so the lecture reads as one voice with interruptions.
 *
 * @param props The segment, the active search term and whether it is the linked row.
 * @returns The row.
 */
export function SegmentRow({ segment, highlight, linked, ref }: SegmentRowProps) {
  const { t } = useTranslation();
  const { speaker } = segment;
  return (
    <li
      ref={ref}
      className={linked ? "kh-linked" : undefined}
      data-highlighted={linked || undefined}
    >
      <span className="kh-ts">{formatClock(segment.start_sec)}</span>
      <p dir={dirOf(segment.text)}>
        {speaker !== DEFAULT_SPEAKER && (
          <>
            <span className="kh-muted">{t(`lectures.speakers.${speaker}`)}</span>
            {": "}
          </>
        )}
        <Highlight component="span" highlight={highlight} inherit>
          {segment.text}
        </Highlight>
      </p>
    </li>
  );
}
