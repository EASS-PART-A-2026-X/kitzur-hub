/**
 * Under a checked part: a link that opens the lecture where the part is taught, with the
 * words said at that moment. It opens in a new tab, because an open practice round lives only on
 * this page.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { PartGrounding } from "../../api/types";
import { ROUTES } from "../../config/constants";
import { dirOf } from "../../lib/text";

interface PartRewatchProps {
  courseId: number;
  grounding: PartGrounding | null | undefined;
}

/**
 * Render the rewatch link and quote, or nothing when the grounding cannot open a lecture.
 *
 * @param props The course and the part's grounding.
 * @returns The rewatch block, or null.
 */
export function PartRewatch({ courseId, grounding }: PartRewatchProps) {
  const { t } = useTranslation();
  const lectureId = grounding?.lecture_id;
  const segmentIndex = grounding?.segment_index;
  const timestamp = grounding?.timestamp;
  if (lectureId == null || segmentIndex == null || !timestamp) return null;
  const quote = grounding?.quote;
  return (
    <div className="kh-rewatch">
      <Link
        className="kh-text-action kh-figures kh-self-start"
        dir="ltr"
        to={ROUTES.lectureSegment(courseId, lectureId, segmentIndex)}
        target="_blank"
        rel="noopener"
        aria-label={t("practice.rewatchLabel", { time: timestamp })}
      >
        {t("practice.rewatch", { time: timestamp })}
      </Link>
      {/* The grounding does not say who spoke, so the quote keeps the neutral voice. */}
      {quote && (
        <Text className="kh-quote kh-quote-other" dir={dirOf(quote)}>
          {quote}
        </Text>
      )}
    </div>
  );
}
