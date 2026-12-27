/**
 * Questions students asked in class, each with the answer given.
 */
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import type { ClassQuestion } from "../../../api/types";
import { keyed } from "../../../lib/listKeys";
import { dirOf } from "../../../lib/text";
import { FormulaText } from "../../FormulaText";
import { SummaryPanel } from "./SummaryPanel";

/**
 * Class questions block; nothing when no one asked.
 *
 * @param props The questions and answers, and the ref the topic map follows.
 * @returns The block, or null.
 */
export function SummaryClassQa({ items, ref }: { items: ClassQuestion[]; ref?: Ref<HTMLElement> }) {
  const { t } = useTranslation();
  if (items.length === 0) return null;
  return (
    <SummaryPanel ref={ref} title={t("lectureAnalysis.classQa")}>
      <dl className="kh-sum-qa">
        {keyed(items, ({ question }) => question).map(({ key, item }) => (
          <div key={key} className="kh-sum-qa-row">
            <dt dir={dirOf(item.question)}>
              <FormulaText>{item.question}</FormulaText>
            </dt>
            <dd dir={dirOf(item.answer)}>
              <FormulaText>{item.answer}</FormulaText>
            </dd>
          </div>
        ))}
      </dl>
    </SummaryPanel>
  );
}
