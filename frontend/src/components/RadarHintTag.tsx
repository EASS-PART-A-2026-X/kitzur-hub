/**
 * The small label of an exam hint: what kind of hint it is.
 */
import { useTranslation } from "react-i18next";
import { RADAR_SIGNAL_KIND } from "../api/generated";
import type { RadarHit, SpeakerRole } from "../api/types";
import { isAskedInClass } from "../lib/examHint";

interface RadarHintTagProps {
  kind: RadarHit["signal_kind"];
  /** Who said the quoted words. */
  speaker: SpeakerRole;
}

/**
 * Name the hint. A student's words are "asked in class" whatever signal the model picked, and only
 * the lecturer's stated "this will be on the exam" earns the accent.
 *
 * @param props The signal kind and who said the quote.
 * @returns The label.
 */
export function RadarHintTag({ kind, speaker }: RadarHintTagProps) {
  const { t } = useTranslation();
  if (isAskedInClass(speaker)) {
    return <span className="kh-tag">{t("exams.radar.askedInClass")}</span>;
  }
  const accent = kind === RADAR_SIGNAL_KIND.EXPLICIT_EXAM;
  return (
    <span className={accent ? "kh-tag kh-tag-accent" : "kh-tag"}>
      {t(`exams.radar.signals.${kind}`)}
    </span>
  );
}
