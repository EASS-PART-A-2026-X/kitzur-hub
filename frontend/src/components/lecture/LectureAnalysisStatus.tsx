/**
 * Live progress of a lecture's analysis, the note that one is already running, or the reason
 * the last one failed.
 */
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { JobProgress } from "../../hooks/useJobEvents";
import { JobProgressCard } from "../JobProgressCard";

interface LectureAnalysisStatusProps {
  /** Live progress of the running analysis, or null when none runs. */
  progress: JobProgress | null;
  /** The last start was refused because an analysis of this lecture is running. */
  busy: boolean;
  /** The newest analysis failed after the summary was last saved. */
  failed: boolean;
}

/**
 * Show the measured steps of a running analysis, the busy note and a calm failure line.
 *
 * @param props The progress, the busy flag and whether the last analysis failed.
 * @returns The status lines, or nothing.
 */
export function LectureAnalysisStatus({ progress, busy, failed }: LectureAnalysisStatusProps) {
  const { t } = useTranslation();
  return (
    <>
      {progress && (
        <JobProgressCard progress={progress} title={t("lectureAnalysis.progressTitle")} />
      )}
      {busy && <Text className="kh-muted">{t("lectureAnalysis.busy")}</Text>}
      {failed && (
        <Text role="alert" className="kh-error">
          {t("lectureAnalysis.failed")}
        </Text>
      )}
    </>
  );
}
