/**
 * Pure helpers for the practice session: resolving which choice part keyboard shortcuts target,
 * telling whether a question still needs answers, and collecting unique lecture moments of missed questions.
 */
import { ANSWER_TYPE } from "../../api/generated";
import type { AttemptResult, PartGrounding, PracticePart, PracticeQuestion } from "../../api/types";
import { CHOICE_PART_ATTR } from "../../config/practice";
import { EMPTY_DRAFT, leafParts, type PartDraft, toAnswer } from "../../lib/practice";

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
 * Resolve the choice part targeted by the number keys: prefers the choice group holding focus
 * (so multi-part cards pick inside the active part). When focus is elsewhere it is the question's
 * single choice part, or the first of several that has no pick yet.
 *
 * @param question The current practice question.
 * @param activeElement The currently focused DOM element, if any.
 * @param drafts What the student entered, by part id.
 * @returns The targeted choice part, or null when there is none.
 */
export function activeChoicePart(
  question: PracticeQuestion,
  activeElement: Element | null,
  drafts: Record<string, PartDraft>,
): PracticePart | null {
  const parts = choiceLeafParts(question);
  if (parts.length === 0) return null;
  const focusedId = activeElement?.closest(`[${CHOICE_PART_ATTR}]`)?.getAttribute(CHOICE_PART_ATTR);
  if (focusedId) {
    const match = parts.find((part) => part.id === focusedId);
    if (match) return match;
  }
  if (parts.length === 1) return parts[0];
  return parts.find((part) => (drafts[part.id] ?? EMPTY_DRAFT).chosen === null) ?? null;
}

/**
 * Whether a question still has parts to answer. Under "choose k" the k answered parts are enough.
 * Rubric parts do not count: they are solved on paper and graded after the check.
 *
 * @param question The current practice question.
 * @param drafts What the student entered, by part id.
 * @returns True while fewer parts are fully answered than the question asks for.
 */
export function needsAnswers(
  question: PracticeQuestion,
  drafts: Record<string, PartDraft>,
): boolean {
  const typed = question.parts
    .map((part) => leafParts([part]).filter((leaf) => leaf.answer_type !== ANSWER_TYPE.RUBRIC))
    .filter((leaves) => leaves.length > 0);
  const answered = typed.filter((leaves) =>
    leaves.every((leaf) => toAnswer(leaf, drafts[leaf.id] ?? EMPTY_DRAFT) !== null),
  );
  return answered.length < Math.min(question.choose_k ?? typed.length, typed.length);
}

/**
 * Whether a checked question still waits for the student's own rubric grading: with every unsaved
 * rubric counted in full, all the parts that count would be correct. A question that lost points on
 * another part that counts is a mistake whatever the rubric says.
 *
 * Developer note: "choose k" counts the parts that earned most, so ticking a rubric can push out a
 * wrong part that counts only because nothing is ticked yet.
 *
 * @param question The practice question.
 * @param result The graded attempt, if any.
 * @returns True when only unsaved rubric ticks keep the question from being decided.
 */
export function awaitsSelfGrading(
  question: PracticeQuestion,
  result: AttemptResult | undefined,
): boolean {
  if (!result || result.correct) return false;
  const byPart = new Map(result.part_results.map((item) => [item.part_id, item]));
  const waiting = new Set(
    result.part_results
      .filter((item) => item.answer_type === ANSWER_TYPE.RUBRIC && !item.answered)
      .map((item) => item.part_id),
  );
  /** Points a part ends with when its waiting rubrics earn everything. @param part The part. */
  const bestPoints = (part: PracticePart) =>
    leafParts([part]).reduce((sum, leaf) => {
      const item = byPart.get(leaf.id);
      return sum + ((waiting.has(leaf.id) ? item?.points : item?.earned) ?? 0);
    }, 0);
  const counted = leafParts(
    [...question.parts]
      .sort((a, b) => bestPoints(b) - bestPoints(a))
      .slice(0, question.choose_k ?? question.parts.length),
  );
  return (
    counted.some((leaf) => waiting.has(leaf.id)) &&
    counted.every((leaf) => waiting.has(leaf.id) || byPart.get(leaf.id)?.correct)
  );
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
  const groundingOf = (part: PracticePart) => byPart.get(part.id)?.grounding ?? part.grounding;
  const missedLeaves = leaves.filter((part) => !byPart.get(part.id)?.correct);
  const preferred = missedLeaves.filter((part) => hasUsableGrounding(groundingOf(part)));
  const source = preferred.length > 0 ? preferred : leaves;
  const seen = new Set<string>();
  const out: PartGrounding[] = [];
  for (const part of source) {
    const grounding = groundingOf(part);
    if (!hasUsableGrounding(grounding)) continue;
    const key = `${grounding.lecture_id}:${grounding.segment_index}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(grounding);
  }
  return out;
}
