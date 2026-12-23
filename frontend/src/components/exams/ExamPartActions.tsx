/**
 * Under a graded top-level part: quiet rewatch links to the lecture moments where it is taught.
 */
import { Group } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { PracticePart } from "../../api/types";
import { ROUTES } from "../../config/constants";

interface ExamPartActionsProps {
  courseId: number;
  part: PracticePart;
}

/** A grounding that can open its lecture at the right moment. */
interface Rewatch {
  lectureId: number;
  segmentIndex: number;
  timestamp: string;
}

/**
 * The rewatch targets of a part and its sub-parts, one per lecture moment.
 *
 * @param part A top-level part.
 * @returns The targets in reading order.
 */
function rewatchTargets(part: PracticePart): Rewatch[] {
  const targets = new Map<string, Rewatch>();
  for (const { grounding } of [part, ...(part.sub_parts ?? [])]) {
    const lectureId = grounding?.lecture_id;
    const segmentIndex = grounding?.segment_index;
    const timestamp = grounding?.timestamp;
    if (lectureId == null || segmentIndex == null || !timestamp) continue;
    targets.set(`${lectureId}-${segmentIndex}`, { lectureId, segmentIndex, timestamp });
  }
  return [...targets.values()];
}

/**
 * Render the part's rewatch links, or nothing when the part has no grounded lecture moment.
 *
 * @param props The course and the part.
 * @returns The link row or null.
 */
export function ExamPartActions({ courseId, part }: ExamPartActionsProps) {
  const { t } = useTranslation();
  const targets = rewatchTargets(part);
  if (targets.length === 0) return null;

  return (
    <Group gap="md" className="kh-part-actions">
      {targets.map((target) => (
        <Link
          key={`${target.lectureId}-${target.segmentIndex}`}
          className="kh-text-action kh-figures"
          dir="ltr"
          to={ROUTES.lectureSegment(courseId, target.lectureId, target.segmentIndex)}
          aria-label={t("exams.mock.results.rewatchLabel", { time: target.timestamp })}
        >
          {t("exams.mock.results.rewatch", { time: target.timestamp })}
        </Link>
      ))}
    </Group>
  );
}
