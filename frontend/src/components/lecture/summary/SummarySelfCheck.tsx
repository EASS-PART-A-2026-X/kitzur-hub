/**
 * Self-check questions; the student answers in their head, then opens the answer.
 */
import { useTranslation } from "react-i18next";
import type { SelfCheckItem } from "../../../api/types";
import { keyed } from "../../../lib/listKeys";
import { dirOf } from "../../../lib/text";
import { FormulaText } from "../../FormulaText";
import { SummaryPanel } from "./SummaryPanel";

/**
 * Self-check block built on native `details`, so the reveal works by keyboard with no state.
 *
 * @param props The questions and answers.
 * @returns The block, or null.
 */
export function SummarySelfCheck({ items }: { items: SelfCheckItem[] }) {
  const { t } = useTranslation();
  if (items.length === 0) return null;
  return (
    <SummaryPanel title={t("lectureAnalysis.selfCheck")}>
      <div className="kh-sum-checks">
        {keyed(items, ({ question }) => question).map(({ key, item }) => (
          <details key={key} className="kh-sum-check">
            <summary dir={dirOf(item.question)}>
              {/* One element: the row is a flex box, where every loose piece becomes a column. */}
              <span>
                <FormulaText>{item.question}</FormulaText>
              </span>
            </summary>
            <p className="kh-sum-check-answer" dir={dirOf(item.answer)}>
              <FormulaText>{item.answer}</FormulaText>
            </p>
          </details>
        ))}
      </div>
    </SummaryPanel>
  );
}
