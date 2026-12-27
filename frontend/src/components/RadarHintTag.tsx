/**
 * The small label of an exam hint: what kind of hint it is.
 */
import { useTranslation } from "react-i18next";
import { type HintSource, hintCategory, isExplicitExam } from "../lib/examHint";

/**
 * Name the hint by its category; only a stated "this will be on the exam" earns the accent.
 *
 * @param props The hint's signal and who said the quote.
 * @returns The label.
 */
export function RadarHintTag({ hint }: { hint: HintSource }) {
  const { t } = useTranslation();
  return (
    <span className={isExplicitExam(hint) ? "kh-tag kh-tag-accent" : "kh-tag"}>
      {t(`exams.radar.signals.${hintCategory(hint)}`)}
    </span>
  );
}
