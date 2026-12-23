/**
 * Shared formatting of exam template validation issues for both inline lists and the disabled
 * Save explanation.
 */
import type { TFunction } from "i18next";
import type { ExamTemplateSpec } from "../api/types";
import type { TemplateIssue } from "./templateValidation";

/**
 * Every value an issue message can interpolate. Developer note: `t()` with a union of keys
 * asks for the values of all of them; each message only reads its own.
 */
const NO_VALUES = { min: 0, max: 0, cap: 0, total: 0, sum: 0, points: 0 };

/**
 * Format one validation issue as localized text, optionally prefixed with its question number.
 *
 * @param issue The validation issue.
 * @param t Active i18next translator.
 * @param spec Optional template spec used to resolve the 1-based question number.
 * @returns Localized issue text.
 */
export function formatTemplateIssue(
  issue: TemplateIssue,
  t: TFunction,
  spec?: ExamTemplateSpec,
): string {
  const values = { ...NO_VALUES, ...issue.params, label: issue.partLabel ?? "" };
  const text = t(`exams.issues.${issue.code}`, values);
  if (!spec || issue.questionId === undefined) return text;
  const index = spec.questions.findIndex((question) => question.id === issue.questionId);
  if (index < 0) return text;
  return t("exams.editor.questionIssuePrefix", { n: index + 1, issue: text });
}
