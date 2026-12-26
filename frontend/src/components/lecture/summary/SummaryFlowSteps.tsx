/**
 * A summary section's step flow: numbered steps in order, joined by arrows.
 */
import { useTranslation } from "react-i18next";
import type { SummaryFlow } from "../../../api/types";
import { dirOf } from "../../../lib/text";
import { FormulaText } from "../../FormulaText";

/**
 * Flow of steps with its label.
 *
 * @param props The flow.
 * @returns The ordered steps.
 */
export function SummaryFlowSteps({ flow }: { flow: SummaryFlow }) {
  const { t } = useTranslation();
  const label = flow.label === "" ? t("lectureAnalysis.flow.label") : flow.label;
  return (
    <div className="kh-sum-flow">
      <span className="kh-sum-label" dir={dirOf(label)}>
        {label}
      </span>
      <ol className="kh-sum-flow-steps">
        {flow.steps.map((step) => (
          <li key={step} className="kh-sum-step" dir={dirOf(step)}>
            <FormulaText>{step}</FormulaText>
          </li>
        ))}
      </ol>
    </div>
  );
}
