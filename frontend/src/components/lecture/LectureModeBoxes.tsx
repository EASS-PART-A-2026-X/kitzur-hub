/**
 * One row of text tabs on a lecture page: Summary, Ask, and Exercise.
 */
import { useTranslation } from "react-i18next";
import { LECTURE_TAB, type LectureTab } from "../../config/constants";

/** The three lecture modes, in page order. The transcript stays in the settings gear. */
const MODES = [
  { tab: LECTURE_TAB.ANALYSIS, label: "lectureAnalysis.tabs.analysis" },
  { tab: LECTURE_TAB.ASK, label: "lectureAnalysis.tabs.ask" },
  { tab: LECTURE_TAB.EXERCISE, label: "lectureAnalysis.tabs.exercise" },
] as const;

interface LectureModeBoxesProps {
  /** Currently active lecture mode. */
  activeTab: LectureTab;
  /** Switch to the chosen mode. */
  onSelect: (mode: LectureTab) => void;
}

/**
 * Single row of text tabs for a lecture, with a gold underline on the active tab.
 *
 * @param props Active mode and selection callback.
 * @returns The tablist of lecture modes.
 */
export function LectureModeBoxes({ activeTab, onSelect }: LectureModeBoxesProps) {
  const { t } = useTranslation();
  return (
    <div className="kh-lecture-tabs" role="tablist" aria-label={t("lectureAnalysis.tabsLabel")}>
      {MODES.map(({ tab: mode, label }) => {
        const active = activeTab === mode;
        return (
          <button
            key={mode}
            type="button"
            role="tab"
            aria-selected={active}
            data-active={active || undefined}
            className="kh-lecture-tab"
            onClick={() => onSelect(mode)}
          >
            {t(label)}
          </button>
        );
      })}
    </div>
  );
}
