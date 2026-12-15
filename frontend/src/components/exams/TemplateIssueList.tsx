/**
 * The problems that keep a template draft from being saved.
 */
import { useTranslation } from "react-i18next";
import type { TemplateIssue } from "../../lib/templateValidation";

/**
 * Every value an issue message can interpolate. Developer note: `t()` with a union of keys
 * asks for the values of all of them; each message only reads its own.
 */
const NO_VALUES = { min: 0, max: 0, cap: 0, total: 0, sum: 0, points: 0 };

/**
 * List issues in plain language, each next to what it is about.
 *
 * @param props The issues; nothing renders when there are none.
 * @returns The list, or nothing.
 */
export function TemplateIssueList({ issues }: { issues: readonly TemplateIssue[] }) {
  const { t } = useTranslation();
  if (issues.length === 0) return null;
  return (
    <ul className="kh-template-issues">
      {issues.map((issue) => {
        const values = { ...NO_VALUES, ...issue.params, label: issue.partLabel ?? "" };
        const text = t(`exams.issues.${issue.code}`, values);
        return (
          <li
            key={`${issue.code}-${issue.questionId ?? ""}-${issue.partId ?? ""}`}
            className="kh-error"
          >
            {text}
          </li>
        );
      })}
    </ul>
  );
}
