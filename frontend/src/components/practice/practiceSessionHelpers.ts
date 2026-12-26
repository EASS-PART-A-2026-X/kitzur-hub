/**
 * Pure helpers for the practice session: resolving which choice part keyboard shortcuts target,
 * collecting unique lecture moments of missed questions, and generating monotonic round ids.
 */
import { ANSWER_TYPE } from "../../api/generated";
import type { AttemptResult, PartGrounding, PracticePart, PracticeQuestion } from "../../api/types";
import { CHOICE_PART_ATTR } from "../../config/practice";
import { leafParts } from "../../lib/practice";

/**
 * All choice leaf parts of a question that have at least one option.
 *
 * @param question The current practice question.
 * @returns Choice parts in reading order.
 */
function choiceLeafParts(question: PracticeQuestion): PracticePart[] {
  return leafParts(question.parts).filter(
    (part) => part.answer_type === ANSWER_TYPE.CHOICE && Boolean(part.options?.length),
  );
}

/**
 * How many options the number keys can pick from: those of the longest choice part.
 *
 * @param question The current practice question.
 * @returns The option count, or 0 when the question has no choice part.
 */
export function longestOptionCount(question: PracticeQuestion): number {
  return Math.max(0, ...choiceLeafParts(question).map((part) => part.options?.length ?? 0));
}

/**
 * Resolve the choice part targeted by the number keys: prefers the choice group holding focus
 * (so multi-part cards pick inside the active part) and falls back to the question's single
 * choice part when focus is elsewhere.
 *
 * @param question The current practice question.
 * @param activeElement The currently focused DOM element, if any.
 * @returns The targeted choice part, or null when ambiguous or absent.
 */
export function activeChoicePart(
  question: PracticeQuestion,
  activeElement: Element | null,
): PracticePart | null {
  const parts = choiceLeafParts(question);
  if (parts.length === 0) return null;
  const focusedId = activeElement?.closest(`[${CHOICE_PART_ATTR}]`)?.getAttribute(CHOICE_PART_ATTR);
  if (focusedId) {
    const match = parts.find((part) => part.id === focusedId);
    if (match) return match;
  }
  return parts.length === 1 ? parts[0] : null;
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
 * back to any grounded part of the question. Parts left out by choose-k did not cost the student
 * anything, so their moments are not listed.
 *
 * @param question The missed question.
 * @param result The graded attempt for that question, if any.
 * @returns Deduplicated groundings in part order.
 */
export function missedGroundings(
  question: PracticeQuestion,
  result: AttemptResult | undefined,
): PartGrounding[] {
  const byPart = new Map((result?.part_results ?? []).map((item) => [item.part_id, item]));
  const leaves = leafParts(question.parts).filter((part) => byPart.get(part.id)?.counted !== false);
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
