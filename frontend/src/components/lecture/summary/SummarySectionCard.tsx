/**
 * One topic of a lecture summary as an open study card: number, title and time, the gist, why
 * it matters, how it works, then an example and a step flow when the topic has them.
 */
import { useTranslation } from "react-i18next";
import type { SummarySection } from "../../../api/types";
import { dirOf } from "../../../lib/text";
import { TimestampJump } from "../TimestampJump";
import { SummaryExampleBlock } from "./SummaryExampleBlock";
import { SummaryFlowSteps } from "./SummaryFlowSteps";
import { summarySectionId } from "./sectionId";

interface SummarySectionCardProps {
  section: SummarySection;
  /** The card's 1-based place in the lecture, shown as its badge and used in its id. */
  number: number;
  /** Open the transcript at the section's segment. */
  onJump: () => void;
}

/**
 * Topic card, always fully open so the summary reads top to bottom like a study sheet.
 *
 * @param props The section, its number and the jump handler.
 * @returns The card.
 */
export function SummarySectionCard({ section, number, onJump }: SummarySectionCardProps) {
  const { t } = useTranslation();
  return (
    <li id={summarySectionId(number)} className="kh-sum-card">
      <div className="kh-sum-head">
        <span className="kh-sum-num" aria-hidden>
          {number}
        </span>
        <h3 className="kh-sum-title" dir={dirOf(section.title)}>
          {section.title}
        </h3>
        <TimestampJump seconds={section.start_sec} onJump={onJump} />
      </div>
      <p className="kh-sum-lead" dir={dirOf(section.what)}>
        {section.what}
      </p>
      {section.why !== "" && (
        <p className="kh-sum-why" dir={dirOf(section.why)}>
          <strong>{t("lectureAnalysis.why")}</strong> {section.why}
        </p>
      )}
      {section.how.length > 0 && (
        <ul className="kh-sum-bullets kh-sum-how" aria-label={t("lectureAnalysis.how")}>
          {section.how.map((step) => (
            <li key={step} dir={dirOf(step)}>
              {step}
            </li>
          ))}
        </ul>
      )}
      {section.example && <SummaryExampleBlock example={section.example} />}
      {section.flow && <SummaryFlowSteps flow={section.flow} />}
    </li>
  );
}
