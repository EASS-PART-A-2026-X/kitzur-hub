/**
 * Client-side checks of an exam template draft, mirroring the rules of
 * contracts/kitzur_contracts/templates.py, so a draft that passes is one the backend accepts.
 */
import { ANSWER_TYPE } from "../api/generated";
import type { ExamTemplateSpec, TemplatePart } from "../api/types";
import {
  PART_POINTS_MAX,
  POINTS_TOLERANCE,
  TEMPLATE_DURATION_MAX,
  TEMPLATE_DURATION_MIN,
  TEMPLATE_ISSUE,
  type TemplateIssueCode,
} from "../config/exams";
import { subPartSum, templateTotalPoints } from "./templateEditor";

/** One problem in a draft, located by question and part when it belongs to one. */
export interface TemplateIssue {
  code: TemplateIssueCode;
  questionId?: string;
  partId?: string;
  partLabel?: string;
  params?: Record<string, number>;
}

/**
 * Problems of one part (and its sub-parts).
 *
 * @param part The part.
 * @param questionId Its question.
 * @returns The issues found.
 */
function partIssues(part: TemplatePart, questionId: string): TemplateIssue[] {
  const at = { questionId, partId: part.id, partLabel: part.label };
  const issues: TemplateIssue[] = [];
  if (!part.label.trim()) issues.push({ code: TEMPLATE_ISSUE.LABEL_REQUIRED, ...at });
  if (!part.pattern.trim()) issues.push({ code: TEMPLATE_ISSUE.PATTERN_REQUIRED, ...at });
  if (!(part.points > 0 && part.points <= PART_POINTS_MAX)) {
    issues.push({ code: TEMPLATE_ISSUE.POINTS_RANGE, ...at, params: { max: PART_POINTS_MAX } });
  }
  const sum = subPartSum(part);
  if (sum !== null && Math.abs(sum - part.points) > POINTS_TOLERANCE) {
    issues.push({ code: TEMPLATE_ISSUE.SUB_PART_SUM, ...at, params: { sum, points: part.points } });
  }
  if (sum === null && part.answer_type === ANSWER_TYPE.FINAL && part.final_format == null) {
    issues.push({ code: TEMPLATE_ISSUE.FINAL_FORMAT_REQUIRED, ...at });
  }
  return [...issues, ...(part.sub_parts ?? []).flatMap((sub) => partIssues(sub, questionId))];
}

/**
 * Check a draft against the contract's rules before it is sent.
 *
 * Developer note: checks are written as "not within range" so an emptied number field (NaN,
 * which fails every comparison) is reported too.
 *
 * @param spec The draft.
 * @returns Every problem found; empty when the draft can be saved.
 */
export function validateTemplate(spec: ExamTemplateSpec): TemplateIssue[] {
  const issues: TemplateIssue[] = [];
  const duration = spec.duration_minutes;
  if (!(duration >= TEMPLATE_DURATION_MIN && duration <= TEMPLATE_DURATION_MAX)) {
    const params = { min: TEMPLATE_DURATION_MIN, max: TEMPLATE_DURATION_MAX };
    issues.push({ code: TEMPLATE_ISSUE.DURATION_RANGE, params });
  }
  const total = templateTotalPoints(spec);
  if (!(spec.cap_points > 0)) issues.push({ code: TEMPLATE_ISSUE.CAP_POSITIVE });
  else if (spec.cap_points > total + POINTS_TOLERANCE) {
    issues.push({ code: TEMPLATE_ISSUE.CAP_ABOVE_TOTAL, params: { cap: spec.cap_points, total } });
  }
  if ((spec.rules ?? []).some((rule) => !rule.trim())) {
    issues.push({ code: TEMPLATE_ISSUE.RULE_EMPTY });
  }
  for (const question of spec.questions) {
    const questionId = question.id;
    if (!question.topic.trim()) issues.push({ code: TEMPLATE_ISSUE.TOPIC_REQUIRED, questionId });
    const k = question.choose_k;
    if (k != null && !(k >= 1 && k < question.parts.length)) {
      const params = { max: question.parts.length - 1 };
      issues.push({ code: TEMPLATE_ISSUE.CHOOSE_K_RANGE, questionId, params });
    }
    issues.push(...question.parts.flatMap((part) => partIssues(part, questionId)));
  }
  return issues;
}
