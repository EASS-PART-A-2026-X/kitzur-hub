/**
 * Under a graded top-level part: rewatch links to where it is taught, and "save to practice".
 */
import { Button, Group } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { PracticePart } from "../../api/types";
import { ROUTES } from "../../config/constants";

interface ExamPartActionsProps {
  courseId: number;
  part: PracticePart;
  /** The part was copied into the practice questions. */
  saved: boolean;
  saving: boolean;
  /** Another part in the same question is currently being saved. */
  saveDisabled: boolean;
  onSave: () => void;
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
 * The links and the save action, or the saved badge with a link to practice.
 *
 * @param props The course, the part and the save state.
 * @returns The action row.
 */
export function ExamPartActions({
  courseId,
  part,
  saved,
  saving,
  saveDisabled,
  onSave,
}: ExamPartActionsProps) {
  const { t } = useTranslation();
  return (
    <Group gap="md" className="kh-part-actions">
      {rewatchTargets(part).map((target) => (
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
      {saved ? (
        <>
          <span className="kh-tag kh-tag-accent">{t("exams.mock.results.savedToPractice")}</span>
          <Link className="kh-text-action" to={ROUTES.section(courseId, "practice")}>
            {t("exams.mock.results.openPractice")}
          </Link>
        </>
      ) : (
        <Button
          variant="default"
          size="xs"
          loading={saving}
          disabled={saveDisabled}
          onClick={onSave}
        >
          {t("exams.mock.results.saveToPractice")}
        </Button>
      )}
    </Group>
  );
}
