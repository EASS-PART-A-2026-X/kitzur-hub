/**
 * The problems that keep a template draft from being saved.
 */
import { useTranslation } from "react-i18next";
import { formatTemplateIssue } from "../../lib/templateIssues";
import type { TemplateIssue } from "../../lib/templateValidation";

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
      {issues.map((issue) => (
        <li
          key={`${issue.code}-${issue.questionId ?? ""}-${issue.partId ?? ""}`}
          className="kh-error"
        >
          {formatTemplateIssue(issue, t)}
        </li>
      ))}
    </ul>
  );
}
