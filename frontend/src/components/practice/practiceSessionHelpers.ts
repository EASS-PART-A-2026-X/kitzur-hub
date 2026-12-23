/**
 * Pure helpers for the practice session: finding single-choice parts for keyboard selection,
 * collecting unique lecture moments of missed questions, and generating monotonic round ids.
 */
import { ANSWER_TYPE } from "../../api/generated";
import type { AttemptResult, PartGrounding, PracticePart, PracticeQuestion } from "../../api/types";
import { leafParts } from "../../lib/practice";

/**
 * Return the single choice leaf part of a question when number-key selection is unambiguous.
 *
 * @param question The current practice question.
 * @returns The choice part, or null when the question has multiple parts or is not choice.
 */
export function singleChoicePart(question: PracticeQuestion): PracticePart | null {
  const leaves = leafParts(question.parts);
  if (leaves.length !== 1) return null;
  const part = leaves[0];
  return part.answer_type === ANSWER_TYPE.CHOICE && part.options?.length ? part : null;
}

/**
 * Check whether a grounding has everything needed to link to a lecture segment.
 *
 * @param grounding Part grounding, if any.
 * @returns True when lecture id, segment index and timestamp are all present.
 */
function hasUsableGrounding(
  grounding: PartGrounding | null | undefined,
): grounding is PartGrounding {
  return (
    grounding?.lecture_id != null && grounding.segment_index != null && Boolean(grounding.timestamp)
  );
}

/**
 * Collect unique lecture moments for a missed question, preferring missed leaf parts and falling
 * back to any grounded part of the question.
 *
 * @param question The missed question.
 * @param result The graded attempt for that question, if any.
 * @returns Deduplicated groundings in part order.
 */
export function missedGroundings(
  question: PracticeQuestion,
  result: AttemptResult | undefined,
): PartGrounding[] {
  const leaves = leafParts(question.parts);
  const byPart = new Map((result?.part_results ?? []).map((item) => [item.part_id, item]));
  const missedLeaves = leaves.filter((part) => !byPart.get(part.id)?.correct);
  const preferred = missedLeaves.filter((part) => hasUsableGrounding(part.grounding));
  const source = preferred.length > 0 ? preferred : leaves;
  const seen = new Set<string>();
  const out: PartGrounding[] = [];
  for (const part of source) {
    if (!hasUsableGrounding(part.grounding)) continue;
    const key = `${part.grounding.lecture_id}:${part.grounding.segment_index}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(part.grounding);
  }
  return out;
}

/**
 * Produce a strictly increasing round id so rapid restarts or retries always remount the session.
 *
 * @param current Previous round id, or null when no round is open.
 * @returns A fresh positive integer greater than `current`.
 */
export function nextRoundId(current: number | null): number {
  return Math.max(Date.now(), (current ?? 0) + 1);
}
