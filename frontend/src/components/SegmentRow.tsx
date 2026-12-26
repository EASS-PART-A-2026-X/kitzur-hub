/**
 * One row of a lecture transcript, with the deep-linked moment set apart as a featured quote.
 */
import { Highlight } from "@mantine/core";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { SPEAKER_ROLE } from "../api/generated";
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
 * One transcript row: start time, then the text with search matches marked. In normal rows only
 * voices other than the lecturer are named; the linked moment stands out larger, in serif when
 * the lecturer speaks, with its time and speaker beneath.
 *
 * @param props The segment, the active search term and whether it is the linked row.
 * @returns The row.
 */
export function SegmentRow({ segment, highlight, linked, ref }: SegmentRowProps) {
  const { t } = useTranslation();
  const { speaker } = segment;

  if (linked) {
    const quoteClass =
      speaker === DEFAULT_SPEAKER
        ? "kh-quote kh-linked-quote"
        : "kh-quote kh-quote-other kh-linked-quote";
    return (
      <li ref={ref} className="kh-linked" data-highlighted="true">
        <p className={quoteClass} dir={dirOf(segment.text)}>
          <Highlight component="span" highlight={highlight} inherit>
            {segment.text}
          </Highlight>
        </p>
        <div className="kh-linked-meta">
          <span className="kh-ts" dir="ltr">
            {formatClock(segment.start_sec)}
          </span>
          {speaker !== SPEAKER_ROLE.UNKNOWN && (
            <>
              <span aria-hidden>{" · "}</span>
              <span className="kh-muted">{t(`lectures.speakers.${speaker}`)}</span>
            </>
          )}
        </div>
      </li>
    );
  }

  return (
    <li ref={ref}>
      <span className="kh-ts" dir="ltr">
        {formatClock(segment.start_sec)}
      </span>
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
