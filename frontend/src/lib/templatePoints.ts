/**
 * Point math of an exam template, mirroring contracts/kitzur_contracts/templates.py.
 */
import type { ExamTemplateSpec, TemplatePart, TemplateQuestion } from "../api/types";

/**
 * Points as they count in a sum. An emptied field (NaN) counts as 0, so a sum on screen never
 * reads "NaN"; validation still reports the empty field itself.
 *
 * @param points A stored points value.
 * @returns The value, or 0 when it is not a number.
 */
function countedPoints(points: number): number {
  return Number.isFinite(points) ? points : 0;
}

/**
 * The sum of a container's sub-part points.
 *
 * @param part A part.
 * @returns The sum, or null for a leaf.
 */
export function subPartSum(part: TemplatePart): number | null {
  const subs = part.sub_parts ?? [];
  return subs.length > 0 ? subs.reduce((sum, sub) => sum + countedPoints(sub.points), 0) : null;
}

/**
 * The most a question can earn: all parts, or its `choose_k` largest.
 *
 * @param question A template question.
 * @returns Its maximum points.
 */
export function templateQuestionPoints(question: TemplateQuestion): number {
  const points = question.parts.map((part) => countedPoints(part.points)).sort((a, b) => b - a);
  const counted = question.choose_k == null ? points : points.slice(0, question.choose_k);
  return counted.reduce((sum, p) => sum + p, 0);
}

/**
 * The most a whole exam can earn before its cap.
 *
 * @param spec A template.
 * @returns The sum of every question's maximum points.
 */
export function templateTotalPoints(spec: ExamTemplateSpec): number {
  return spec.questions.reduce((sum, question) => sum + templateQuestionPoints(question), 0);
}

/**
 * Keep the cap of a new template equal to its total, until the student sets another cap.
 *
 * @param before The template before an edit.
 * @param after The template after it.
 * @returns The edited template, with its cap moved along when it matched the total before.
 */
export function withFollowingCap(
  before: ExamTemplateSpec,
  after: ExamTemplateSpec,
): ExamTemplateSpec {
  const follows =
    after.cap_points === before.cap_points && before.cap_points === templateTotalPoints(before);
  return follows ? { ...after, cap_points: templateTotalPoints(after) } : after;
}
