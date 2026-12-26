/**
 * A summary section's worked example: the problem, its solution and the line to remember.
 */
import { useTranslation } from "react-i18next";
import type { SummaryExample } from "../../../api/types";
import { dirOf } from "../../../lib/text";
import { FormulaText } from "../../FormulaText";

/**
 * Example box; empty parts are left out.
 *
 * @param props The example.
 * @returns The box.
 */
export function SummaryExampleBlock({ example }: { example: SummaryExample }) {
  const { t } = useTranslation();
  const rows = [
    { key: "problem", label: t("lectureAnalysis.example.problem"), text: example.problem },
    { key: "solution", label: t("lectureAnalysis.example.solution"), text: example.solution },
    { key: "takeaway", label: t("lectureAnalysis.example.takeaway"), text: example.takeaway },
  ] as const;
  return (
    <dl className="kh-sum-example" aria-label={t("lectureAnalysis.example.title")}>
      {rows
        .filter((row) => row.text !== "")
        .map((row) => (
          <div key={row.key} className="kh-sum-example-row" data-part={row.key}>
            <dt>{row.label}</dt>
            <dd dir={dirOf(row.text)}>
              <FormulaText>{row.text}</FormulaText>
            </dd>
          </div>
        ))}
    </dl>
  );
}
