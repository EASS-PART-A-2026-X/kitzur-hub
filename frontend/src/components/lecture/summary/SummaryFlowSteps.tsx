/**
 * A summary section's step flow: numbered steps in order, joined by arrows.
 */
import { useTranslation } from "react-i18next";
import type { SummaryFlow } from "../../../api/types";
import { keyed } from "../../../lib/listKeys";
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
    <div>
      <span className="kh-sum-label" dir={dirOf(label)}>
        {label}
      </span>
      <ol className="kh-sum-flow-steps">
        {keyed(flow.steps, (step) => step).map(({ key, item: step }) => (
          <li key={key} className="kh-sum-step" dir={dirOf(step)}>
            {/* One element: the row is a flex box, where every loose piece becomes a column. */}
            <span>
              <FormulaText>{step}</FormulaText>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
