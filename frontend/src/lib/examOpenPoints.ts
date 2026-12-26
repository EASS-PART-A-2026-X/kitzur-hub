/**
 * Pure helpers for the points a submitted exam still leaves open: which ungraded rubric parts can
 * change the score, and by how much, with "choose k of n" counted the way the server grades it.
 */
import { ANSWER_TYPE } from "../api/generated";
import type { MockExamAttemptDetail, MockExamQuestion, QuestionGradeResult } from "../api/types";
import { EXAM_POINTS_ROUND_FACTOR, POINTS_TOLERANCE } from "../config/exams";
import { leafParts } from "./practice";

/** Summary of rubric parts still awaiting self-grading. */
interface UngradedSummary {
  /** Number of rubric leaf parts whose grading can still change the score. */
  count: number;
  /** Maximum points grading them can still add. */
  openPoints: number;
}

/** What one top-level part earned so far and can still earn. */
interface PartOutlook {
  earned: number;
  /** Earned points with every ungraded rubric leaf counted in full. */
  best: number;
  ungradedCount: number;
}

const NOTHING_OPEN: UngradedSummary = { count: 0, openPoints: 0 };

/**
 * Round points to avoid binary floating-point artifacts.
 *
 * @param value Raw point value.
 * @returns Rounded value.
 */
export function roundPoints(value: number): number {
  return Math.round(value * EXAM_POINTS_ROUND_FACTOR) / EXAM_POINTS_ROUND_FACTOR;
}

/**
 * Add up each top-level part's leaves, since "choose k" ranks whole parts.
 *
 * @param question The exam question.
 * @param result Its grade result.
 * @returns One outlook per top-level part.
 */
function partOutlooks(question: MockExamQuestion, result: QuestionGradeResult): PartOutlook[] {
  const results = new Map(result.part_results.map((part) => [part.part_id, part]));
  return question.parts.map((part) => {
    const outlook: PartOutlook = { earned: 0, best: 0, ungradedCount: 0 };
    for (const leaf of leafParts([part])) {
      const graded = results.get(leaf.id);
      if (!graded) continue;
      const ungraded = graded.answer_type === ANSWER_TYPE.RUBRIC && !graded.answered;
      outlook.earned += graded.earned;
      outlook.best += ungraded ? graded.points : graded.earned;
      if (ungraded) outlook.ungradedCount += 1;
    }
    return outlook;
  });
}

/**
 * The k highest values, which are the ones "choose k" counts.
 *
 * @param points One value per top-level part.
 * @param k How many parts count, or null when all do.
 * @returns The counted values, highest first.
 */
function countedPoints(points: number[], k: number | null): number[] {
  return points.sort((a, b) => b - a).slice(0, k ?? points.length);
}

/**
 * Count the rubric parts that can still change one question's score, and the points they can add.
 *
 * Developer note: the server counts the k parts that earned most, so a part changes the score
 * only when its best outcome beats the lowest counted part. A skipped part that cannot is left
 * out, or the exam would stay interim forever. `_awaits_ticks` in
 * backend/app/mock_exams/grading.py follows the same rule for the exam card.
 *
 * @param question The exam question.
 * @param result Its grade result, if present.
 * @returns Count and open points for that question.
 */
function questionUngraded(
  question: MockExamQuestion,
  result: QuestionGradeResult | undefined,
): UngradedSummary {
  if (!result) return NOTHING_OPEN;
  const parts = partOutlooks(question, result);
  const lowestCounted = Math.min(
    ...countedPoints(
      parts.map((part) => part.earned),
      question.choose_k,
    ),
  );
  const open = parts.filter(
    (part) => part.ungradedCount > 0 && part.best > lowestCounted + POINTS_TOLERANCE,
  );
  if (open.length === 0) return NOTHING_OPEN;
  const best = countedPoints(
    parts.map((part) => part.best),
    question.choose_k,
  );
  return {
    count: open.reduce((sum, part) => sum + part.ungradedCount, 0),
    openPoints: roundPoints(best.reduce((sum, points) => sum + points, 0) - result.earned_points),
  };
}

/**
 * Tell whether self-grading can still change a question's points.
 *
 * @param question The exam question.
 * @param result Its grade result, if present.
 * @returns True when an ungraded rubric part can still add points.
 */
export function questionNeedsGrading(
  question: MockExamQuestion,
  result: QuestionGradeResult | undefined,
): boolean {
  return questionUngraded(question, result).count > 0;
}

/**
 * Sum the ungraded rubric parts and open points per topic.
 *
 * @param attempt The submitted attempt.
 * @returns Map from topic name to its ungraded count and open points.
 */
export function ungradedByTopic(attempt: MockExamAttemptDetail): Map<string, UngradedSummary> {
  const results = new Map(attempt.question_results.map((item) => [item.question_id, item]));
  const map = new Map<string, UngradedSummary>();
  for (const question of attempt.exam.questions) {
    const item = questionUngraded(question, results.get(question.id));
    if (item.count === 0) continue;
    const prev = map.get(question.topic) ?? NOTHING_OPEN;
    map.set(question.topic, {
      count: prev.count + item.count,
      openPoints: roundPoints(prev.openPoints + item.openPoints),
    });
  }
  return map;
}

/**
 * Sum the ungraded rubric parts and open points of a whole attempt, up to the exam's cap.
 *
 * Developer note: an attempt's `max_points` is the exam's cap. A bonus exam may offer more points
 * than that, so a score already at the cap is final whatever is still unticked. `is_fully_graded`
 * in backend/app/mock_exams/grading.py follows the same rule.
 *
 * @param attempt The submitted attempt.
 * @returns Total ungraded count and open points.
 */
export function ungradedSummary(attempt: MockExamAttemptDetail): UngradedSummary {
  const headroom = Math.max(0, attempt.max_points - (attempt.capped_points ?? 0));
  if (headroom <= POINTS_TOLERANCE) return NOTHING_OPEN;
  let { count, openPoints } = NOTHING_OPEN;
  for (const topic of ungradedByTopic(attempt).values()) {
    count += topic.count;
    openPoints += topic.openPoints;
  }
  return { count, openPoints: roundPoints(Math.min(openPoints, headroom)) };
}
