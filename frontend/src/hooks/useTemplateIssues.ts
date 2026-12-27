/**
 * The problems of an exam template draft, and which of them to show. A field nobody filled yet is
 * not a mistake, so its problem waits until the field is left or a save is tried.
 */
import { useMemo, useState } from "react";
import type { ExamTemplateSpec } from "../api/types";
import { TEMPLATE_EMPTY_ISSUES, type TemplateIssueCode } from "../config/exams";
import { type TemplateIssue, validateTemplate } from "../lib/templateValidation";

/** Says that the student left a field, which its problem code and place identify. */
export type LeaveTemplateField = (
  code: TemplateIssueCode,
  questionId?: string,
  partId?: string,
) => void;

/**
 * Name one problem in a draft.
 *
 * @param issue The problem's code and place.
 * @returns The key.
 */
function issueKey({ code, questionId, partId }: TemplateIssue): string {
  return JSON.stringify([code, questionId, partId]);
}

/**
 * Check a draft on every change.
 *
 * @param draft The template as edited.
 * @returns The problems to show, whether the draft can be saved, and the two ways to show an
 *   empty field's problem: `leave` for one field, `reveal` for all of them.
 */
export function useTemplateIssues(draft: ExamTemplateSpec) {
  const all = useMemo(() => validateTemplate(draft), [draft]);
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const shown = useMemo(
    () =>
      all.filter((issue) => !TEMPLATE_EMPTY_ISSUES.has(issue.code) || seen.has(issueKey(issue))),
    [all, seen],
  );
  const leave: LeaveTemplateField = (code, questionId, partId) =>
    setSeen((keys) => new Set(keys).add(issueKey({ code, questionId, partId })));
  return {
    shown,
    valid: all.length === 0,
    leave,
    reveal: () => setSeen((keys) => new Set([...keys, ...all.map(issueKey)])),
  };
}
