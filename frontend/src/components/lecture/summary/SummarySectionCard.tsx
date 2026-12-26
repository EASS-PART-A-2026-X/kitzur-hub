/**
 * One topic of a lecture summary as an open study card: number, title and time, the gist, why
 * it matters, how it works, then an example and a step flow when the topic has them.
 */
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import type { SummarySection } from "../../../api/types";
import { summarySectionId } from "../../../lib/lectureAnalysis";
import { keyed } from "../../../lib/listKeys";
import { dirOf } from "../../../lib/text";
import { FormulaText } from "../../FormulaText";
import { TimestampJump } from "../TimestampJump";
import { SummaryExampleBlock } from "./SummaryExampleBlock";
import { SummaryFlowSteps } from "./SummaryFlowSteps";

interface SummarySectionCardProps {
  section: SummarySection;
  /** The card's 1-based place in the lecture, shown as its badge and used in its id. */
  number: number;
  /** The card's list item, so the topic map can follow and scroll to it. */
  ref?: Ref<HTMLLIElement>;
  /** Open the transcript at the section's segment. */
  onJump: () => void;
}

/**
 * Topic card, always fully open so the summary reads top to bottom like a study sheet.
 *
 * @param props The section, its number, the jump handler and its ref.
 * @returns The card.
 */
export function SummarySectionCard({ section, number, onJump, ref }: SummarySectionCardProps) {
  const { t } = useTranslation();
  return (
    <li id={summarySectionId(number)} className="kh-sum-card" ref={ref}>
      <div className="kh-sum-head">
        <span className="kh-sum-num" aria-hidden>
          {number}
        </span>
        <h3 className="kh-sum-title" dir={dirOf(section.title)}>
          <FormulaText>{section.title}</FormulaText>
        </h3>
        <TimestampJump seconds={section.start_sec} onJump={onJump} />
      </div>
      <p className="kh-sum-lead" dir={dirOf(section.what)}>
        <FormulaText>{section.what}</FormulaText>
      </p>
      {section.why !== "" && (
        <p className="kh-sum-why" dir={dirOf(section.why)}>
          <strong>{t("lectureAnalysis.why")}</strong> <FormulaText>{section.why}</FormulaText>
        </p>
      )}
      {section.how.length > 0 && (
        <ul className="kh-sum-bullets" aria-label={t("lectureAnalysis.how")}>
          {keyed(section.how, (step) => step).map(({ key, item: step }) => (
            <li key={key} dir={dirOf(step)}>
              <FormulaText>{step}</FormulaText>
            </li>
          ))}
        </ul>
      )}
      {section.example && <SummaryExampleBlock example={section.example} />}
      {section.flow && <SummaryFlowSteps flow={section.flow} />}
    </li>
  );
}
