/**
 * Self-check questions; the student answers in their head, then opens the answer.
 */
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import type { SelfCheckItem } from "../../../api/types";
import { keyed } from "../../../lib/listKeys";
import { dirOf } from "../../../lib/text";
import { FormulaText } from "../../FormulaText";
import { SummaryPanel } from "./SummaryPanel";

/**
 * Self-check block built on native `details`, so the reveal works by keyboard with no state.
 *
 * @param props The questions and answers, and the ref the topic map follows.
 * @returns The block, or null.
 */
export function SummarySelfCheck({
  items,
  ref,
}: {
  items: SelfCheckItem[];
  ref?: Ref<HTMLElement>;
}) {
  const { t } = useTranslation();
  if (items.length === 0) return null;
  return (
    <SummaryPanel ref={ref} title={t("lectureAnalysis.selfCheck")}>
      <div className="kh-sum-checks">
        {keyed(items, ({ question }) => question).map(({ key, item }) => (
          <details key={key} className="kh-sum-check">
            <summary>
              {/* One element: the row is a flex box, where every loose piece becomes a column. */}
              <span className="kh-sum-check-question" dir={dirOf(item.question)}>
                <FormulaText>{item.question}</FormulaText>
              </span>
              <span className="kh-sum-check-cue">
                <span data-when="closed">{t("lectureAnalysis.showAnswer")}</span>
                <span data-when="open">{t("lectureAnalysis.hideAnswer")}</span>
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
