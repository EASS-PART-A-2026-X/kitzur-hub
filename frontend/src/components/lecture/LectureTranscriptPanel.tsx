/**
 * The full transcript under a bar that stays on screen, with jumps to its ends and the way back to
 * the summary.
 */
import { Button } from "@mantine/core";
import { IconArrowRight } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { Segment } from "../../api/types";
import { ICON_SIZE } from "../../config/constants";
import { LectureScrollButtons } from "./LectureScrollButtons";
import { LectureTranscript } from "./LectureTranscript";

interface LectureTranscriptPanelProps {
  segments: Segment[];
  /** The block a deep link points at, or null. */
  target: number | null;
  /** Return to the summary. */
  onBack: () => void;
}

/**
 * Show the transcript. The bar names it, because no tab is selected while it is open.
 *
 * @param props The transcript, the linked block and the return handler.
 * @returns The panel.
 */
export function LectureTranscriptPanel({ segments, target, onBack }: LectureTranscriptPanelProps) {
  const { t } = useTranslation();
  return (
    <div className="kh-la-transcript">
      <div className="kh-lecture-transcript-bar">
        <h2 className="kh-lecture-transcript-title">{t("lectureAnalysis.fullTranscript")}</h2>
        <LectureScrollButtons />
        <Button
          variant="default"
          size="xs"
          leftSection={<IconArrowRight size={ICON_SIZE.MENU} aria-hidden />}
          onClick={onBack}
        >
          {t("lectureAnalysis.backToSummary")}
        </Button>
      </div>
      <LectureTranscript segments={segments} target={target} />
    </div>
  );
}
