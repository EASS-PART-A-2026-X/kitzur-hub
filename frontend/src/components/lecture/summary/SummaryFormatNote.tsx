/**
 * Shown in place of a summary that was removed because it was written in the old format.
 */
import { Button, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";

interface SummaryFormatNoteProps {
  onAnalyze: () => void;
  starting: boolean;
}

/**
 * Note that the summary format changed, with the Analyze button that writes a new one.
 *
 * @param props The analyze handler and whether a run is starting.
 * @returns The note.
 */
export function SummaryFormatNote({ onAnalyze, starting }: SummaryFormatNoteProps) {
  const { t } = useTranslation();
  return (
    <section className="kh-la-block kh-sum-note" aria-label={t("lectureAnalysis.formatNote.title")}>
      <h2 className="kh-la-heading">{t("lectureAnalysis.formatNote.title")}</h2>
      <Text className="kh-muted">{t("lectureAnalysis.formatNote.body")}</Text>
      <Button onClick={onAnalyze} loading={starting}>
        {t("lectureAnalysis.reanalyze")}
      </Button>
    </section>
  );
}
