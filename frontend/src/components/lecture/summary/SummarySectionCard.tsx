/**
 * One topic of a lecture summary as a card: its time, title and gist up front; why it matters,
 * how it works, an example and a step flow one click away.
 */
import { UnstyledButton } from "@mantine/core";
import { IconChevronDown } from "@tabler/icons-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SummarySection } from "../../../api/types";
import { ICON_SIZE } from "../../../config/constants";
import { dirOf } from "../../../lib/text";
import { TimestampJump } from "../TimestampJump";
import { SummaryExampleBlock } from "./SummaryExampleBlock";
import { SummaryFlowSteps } from "./SummaryFlowSteps";

interface SummarySectionCardProps {
  section: SummarySection;
  /** Whether the card starts open. */
  initiallyOpen: boolean;
  /** Open the transcript at the section's segment. */
  onJump: () => void;
}

/**
 * Collapsible topic card. The body mounts only while open (so closed topics stay out of the
 * page and the accessibility tree) and eases in through a CSS reveal on mount.
 *
 * @param props The section, whether it starts open, and the jump handler.
 * @returns The card.
 */
export function SummarySectionCard({ section, initiallyOpen, onJump }: SummarySectionCardProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(initiallyOpen);
  const bodyId = useId();
  return (
    <li className="kh-sum-card" data-open={open}>
      <div className="kh-sum-top">
        <TimestampJump seconds={section.start_sec} onJump={onJump} />
        <UnstyledButton
          className="kh-sum-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={t("lectureAnalysis.expand", { title: section.title })}
          onClick={() => setOpen((value) => !value)}
        >
          <h4 className="kh-sum-title" dir={dirOf(section.title)}>
            {section.title}
          </h4>
          <p className="kh-sum-what" dir={dirOf(section.what)}>
            {section.what}
          </p>
          <span className="kh-sum-badges">
            {section.example && (
              <span className="kh-sum-badge">{t("lectureAnalysis.example.badge")}</span>
            )}
            {section.flow && (
              <span className="kh-sum-badge">{t("lectureAnalysis.flow.badge")}</span>
            )}
          </span>
        </UnstyledButton>
        <IconChevronDown size={ICON_SIZE.TEXT} className="kh-sum-chevron" aria-hidden />
      </div>
      {open && (
        <div id={bodyId} className="kh-sum-body">
          <div className="kh-sum-why">
            <span className="kh-sum-label">{t("lectureAnalysis.why")}</span>
            <p dir={dirOf(section.why)}>{section.why}</p>
          </div>
          <div>
            <span className="kh-sum-label">{t("lectureAnalysis.how")}</span>
            <ol className="kh-sum-how">
              {section.how.map((step) => (
                <li key={step} dir={dirOf(step)}>
                  {step}
                </li>
              ))}
            </ol>
          </div>
          {section.example && <SummaryExampleBlock example={section.example} />}
          {section.flow && <SummaryFlowSteps flow={section.flow} />}
        </div>
      )}
    </li>
  );
}
