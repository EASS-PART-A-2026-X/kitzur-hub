/**
 * Pure helpers for submitted mock exam results and reachable part stimuli.
 */
import { ANSWER_TYPE } from "../api/generated";
import type {
  MockExamAttemptDetail,
  MockExamQuestion,
  PartGrounding,
  PartResult,
  PracticePart,
  QuestionGradeResult,
  RubricAnswer,
  Stimulus,
} from "../api/types";
import { EXAM_POINTS_ROUND_FACTOR, STUDY_NEXT_MAX_GAPS } from "../config/exams";
import { EMPTY_DRAFT, leafParts, type PartDraft } from "./practice";

/** One optimistic rubric toggle waiting on the server's regraded attempt. */
export interface PendingTick {
  partId: string;
  ticked: string[];
}

/** Summary of rubric parts still awaiting self-grading. */
interface UngradedSummary {
  /** Number of rubric leaf parts not yet self-graded. */
  count: number;
  /** Maximum points still open across those ungraded parts. */
  openPoints: number;
}

/** One topic gap for the "what to study next" section. */
interface StudyGap {
  topic: string;
  lostPoints: number;
  earnedPoints: number;
  maxPoints: number;
  /** Best available lecture moment for this topic, if grounded. */
  grounding: PartGrounding | null;
}

/**
 * Round points to avoid binary floating-point artifacts.
 *
 * @param value Raw point value.
 * @returns Rounded value.
 */
function roundPoints(value: number): number {
  return Math.round(value * EXAM_POINTS_ROUND_FACTOR) / EXAM_POINTS_ROUND_FACTOR;
}

/**
 * Tell whether a graded question still has at least one rubric part awaiting self-grading.
 *
 * @param result One question's grade result, if present.
 * @returns True when any rubric part has not been graded yet.
 */
export function questionNeedsGrading(result: QuestionGradeResult | undefined): boolean {
  if (!result) return false;
  return result.part_results.some(
    (part) => part.answer_type === ANSWER_TYPE.RUBRIC && !part.answered,
  );
}

/**
 * Count ungraded rubric parts and open points for one question, capped by its remaining
 * headroom (`max_points - earned_points`) so choose-k rubric parts never over-count.
 *
 * @param question One graded question result.
 * @returns Count and open points for that question.
 */
function questionUngraded(question: QuestionGradeResult): UngradedSummary {
  const ungraded = question.part_results.filter(
    (part) => part.answer_type === ANSWER_TYPE.RUBRIC && !part.answered,
  );
  if (ungraded.length === 0) return { count: 0, openPoints: 0 };
  const rawOpen = ungraded.reduce((sum, part) => sum + part.points, 0);
  const headroom = Math.max(0, question.max_points - question.earned_points);
  return { count: ungraded.length, openPoints: Math.min(rawOpen, headroom) };
}

/**
 * Count ungraded rubric parts and compute how many points remain open across them.
 *
 * @param results All graded question results of an attempt.
 * @returns Total ungraded count and open points.
 */
export function ungradedSummary(results: readonly QuestionGradeResult[]): UngradedSummary {
  let count = 0;
  let openPoints = 0;
  for (const question of results) {
    const item = questionUngraded(question);
    count += item.count;
    openPoints += item.openPoints;
  }
  return { count, openPoints: roundPoints(openPoints) };
}

/**
 * Aggregate ungraded rubric counts and headroom-capped open points per topic.
 *
 * @param results All graded question results of an attempt.
 * @returns Map from topic name to its ungraded count and open points.
 */
export function ungradedByTopic(
  results: readonly QuestionGradeResult[],
): Map<string, UngradedSummary> {
  const map = new Map<string, UngradedSummary>();
  for (const question of results) {
    const item = questionUngraded(question);
    if (item.count === 0) continue;
    const prev = map.get(question.topic) ?? { count: 0, openPoints: 0 };
    map.set(question.topic, {
      count: prev.count + item.count,
      openPoints: roundPoints(prev.openPoints + item.openPoints),
    });
  }
  return map;
}

/**
 * Tell whether a grounding carries a usable lecture link.
 *
 * @param grounding Part grounding, if any.
 * @returns True when lecture id, segment index and timestamp are all present.
 */
function hasLectureMoment(grounding: PartGrounding | null | undefined): grounding is PartGrounding {
  return (
    grounding?.lecture_id != null && grounding.segment_index != null && Boolean(grounding.timestamp)
  );
}

/**
 * Pick the most relevant lecture moment for a topic: prefer a part that lost points, falling
 * back to any grounded part under the same topic.
 *
 * @param attempt The submitted attempt.
 * @param topic The topic name.
 * @returns The chosen grounding, or null when none exists.
 */
function topicGrounding(attempt: MockExamAttemptDetail, topic: string): PartGrounding | null {
  const resultsByQuestion = new Map(
    attempt.question_results.map((q) => [
      q.question_id,
      new Map(q.part_results.map((part) => [part.part_id, part])),
    ]),
  );
  let fallback: PartGrounding | null = null;
  for (const question of attempt.exam.questions) {
    if (question.topic !== topic) continue;
    const partResults = resultsByQuestion.get(question.id);
    for (const part of question.parts) {
      const candidates = [part, ...(part.sub_parts ?? [])];
      for (const candidate of candidates) {
        if (!hasLectureMoment(candidate.grounding)) continue;
        const result = partResults?.get(candidate.id);
        const awaiting = result?.answer_type === ANSWER_TYPE.RUBRIC && !result.answered;
        if (result && !awaiting && result.earned < result.points) return candidate.grounding;
        if (!fallback) fallback = candidate.grounding;
      }
    }
  }
  return fallback;
}

/**
 * Compute up to `limit` biggest topic gaps ordered by really-lost points descending,
 * excluding open points of ungraded rubric parts.
 *
 * @param attempt The submitted attempt.
 * @param limit Maximum gaps to return.
 * @returns Ranked topic gaps with their lecture moments.
 */
export function studyNextGaps(
  attempt: MockExamAttemptDetail,
  limit: number = STUDY_NEXT_MAX_GAPS,
): StudyGap[] {
  const openByTopic = ungradedByTopic(attempt.question_results);
  return attempt.topic_scores
    .map((score) => {
      const openPoints = openByTopic.get(score.topic)?.openPoints ?? 0;
      return {
        topic: score.topic,
        lostPoints: roundPoints(Math.max(0, score.max_points - score.earned_points - openPoints)),
        earnedPoints: score.earned_points,
        maxPoints: score.max_points,
        grounding: topicGrounding(attempt, score.topic),
      };
    })
    .filter((gap) => gap.lostPoints > 0)
    .sort((a, b) => b.lostPoints - a.lostPoints)
    .slice(0, limit);
}

/**
 * Resolve the stimuli relevant to one top-level part.
 *
 * When the part or any of its sub-parts declares `stimulus_refs`, only those stimuli are
 * returned; otherwise all shared and own stimuli of the question are returned so the student
 * can always pull up a graph or table from the part.
 *
 * @param question The exam question.
 * @param part A top-level part of the question.
 * @returns Relevant stimuli in display order.
 */
export function partStimuliFor(question: MockExamQuestion, part: PracticePart): Stimulus[] {
  const all = [...question.shared_stimuli, ...question.stimuli];
  if (all.length === 0) return [];
  const refs = new Set<string>([
    ...(part.stimulus_refs ?? []),
    ...leafParts([part]).flatMap((leaf) => leaf.stimulus_refs ?? []),
  ]);
  if (refs.size === 0) return all;
  const matched = all.filter((stimulus) => refs.has(stimulus.id));
  return matched.length > 0 ? matched : all;
}

/**
 * Rebuild the immutable choice and final drafts the student submitted for one question.
 *
 * @param answers Submitted answers for the question.
 * @returns Drafts by part id.
 */
export function submittedDrafts(
  answers: MockExamAttemptDetail["answers"][number] | undefined,
): Record<string, PartDraft> {
  const drafts: Record<string, PartDraft> = {};
  for (const answer of answers ?? []) {
    const draft = { ...EMPTY_DRAFT };
    if (answer.answer_type === ANSWER_TYPE.CHOICE) draft.chosen = answer.chosen_index;
    else if (answer.answer_type === ANSWER_TYPE.FINAL) draft.value = answer.value;
    drafts[answer.part_id] = draft;
  }
  return drafts;
}

/**
 * Merge server rubric ticks (and any in-flight optimistic toggle) onto the submitted drafts.
 *
 * @param base Immutable choice and final drafts.
 * @param results Graded part results by part id.
 * @param pending In-flight rubric toggle, if any.
 * @returns Complete drafts by part id.
 */
export function mergedDrafts(
  base: Record<string, PartDraft>,
  results: Record<string, PartResult>,
  pending: PendingTick | null,
): Record<string, PartDraft> {
  const drafts: Record<string, PartDraft> = { ...base };
  for (const result of Object.values(results)) {
    if (result.answer_type !== ANSWER_TYPE.RUBRIC) continue;
    const ticked = pending?.partId === result.part_id ? pending.ticked : (result.ticked ?? []);
    drafts[result.part_id] = { ...EMPTY_DRAFT, ticked };
  }
  return drafts;
}

/**
 * Build rubric answers for every rubric part of a question that has not been graded yet.
 *
 * @param graded The question's graded result, if present.
 * @param drafts Current drafts by part id.
 * @returns Rubric answers ready for `PATCH /rubric`.
 */
export function ungradedRubricAnswers(
  graded: QuestionGradeResult | undefined,
  drafts: Record<string, PartDraft>,
): RubricAnswer[] {
  return (graded?.part_results ?? [])
    .filter((part) => part.answer_type === ANSWER_TYPE.RUBRIC && !part.answered)
    .map((part) => ({
      answer_type: ANSWER_TYPE.RUBRIC,
      part_id: part.part_id,
      ticked: drafts[part.part_id]?.ticked ?? [],
    }));
}
