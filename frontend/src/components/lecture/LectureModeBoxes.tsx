/**
 * Three clickable mode boxes on a lecture page: Summary, Ask, and Exercise.
 */
import { IconCards, IconMessageQuestion, IconNotes } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { LECTURE_TAB, type LectureTab } from "../../config/constants";

/** The three mode boxes, in page order. The transcript opens from the gear or a quote. */
const MODES = [
  {
    tab: LECTURE_TAB.ANALYSIS,
    Icon: IconNotes,
    label: "lectureAnalysis.tabs.analysis",
    desc: "lectureAnalysis.modes.summaryDesc",
  },
  {
    tab: LECTURE_TAB.ASK,
    Icon: IconMessageQuestion,
    label: "lectureAnalysis.tabs.ask",
    desc: "lectureAnalysis.modes.askDesc",
  },
  {
    tab: LECTURE_TAB.EXERCISE,
    Icon: IconCards,
    label: "lectureAnalysis.tabs.exercise",
    desc: "lectureAnalysis.modes.exerciseDesc",
  },
] as const;

interface LectureModeBoxesProps {
  /** Currently active lecture mode. */
  activeTab: LectureTab;
  /** Switch to the chosen mode. */
  onSelect: (mode: LectureTab) => void;
}

/**
 * Clickable mode selector cards for a lecture.
 *
 * @param props Active mode and selection callback.
 * @returns The tablist of mode cards.
 */
export function LectureModeBoxes({ activeTab, onSelect }: LectureModeBoxesProps) {
  const { t } = useTranslation();
  return (
    <div className="kh-lecture-modes" role="tablist" aria-label={t("lectureAnalysis.tabsLabel")}>
      {MODES.map(({ tab: mode, Icon, label, desc }) => {
        const active = activeTab === mode;
        return (
          <button
            key={mode}
            type="button"
            role="tab"
            aria-selected={active}
            data-active={active || undefined}
            className="kh-lecture-mode-card"
            onClick={() => onSelect(mode)}
          >
            <Icon aria-hidden className="kh-lecture-mode-icon" />
            <span className="kh-lecture-mode-title">{t(label)}</span>
            <span className="kh-lecture-mode-desc">{t(desc)}</span>
          </button>
        );
      })}
    </div>
  );
}
