/**
 * One row of text tabs on a lecture page (Summary, Ask, and Exercise) with the open mode's panel.
 */
import { Tabs } from "@mantine/core";
import type { ReactNode } from "react";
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
  /** The active mode's content. */
  children: ReactNode;
}

/**
 * Text tabs for a lecture, with a gold underline on the active tab, above the active panel.
 *
 * Developer note: the transcript opens from the settings gear and has no tab, so it selects none
 * and its panel is a plain block. The other panels stay in the page empty, because every tab
 * names its panel in `aria-controls`.
 *
 * @param props Active mode, selection callback and the active mode's content.
 * @returns The tablist of lecture modes and the active panel.
 */
export function LectureModeBoxes({ activeTab, onSelect, children }: LectureModeBoxesProps) {
  const { t } = useTranslation();
  const selected = MODES.find(({ tab }) => tab === activeTab)?.tab ?? null;

  /** Open the mode of a clicked or arrowed-to tab. @param value The tab's value. */
  const select = (value: string | null) => {
    const mode = MODES.find(({ tab }) => tab === value);
    if (mode) onSelect(mode.tab);
  };

  return (
    <Tabs value={selected} onChange={select} keepMounted={false} unstyled className="kh-page">
      <Tabs.List className="kh-lecture-tabs" aria-label={t("lectureAnalysis.tabsLabel")}>
        {MODES.map(({ tab, label }) => (
          <Tabs.Tab key={tab} value={tab} className="kh-lecture-tab">
            {t(label)}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {MODES.map(({ tab }) => (
        <Tabs.Panel key={tab} value={tab} className="kh-lecture-panel">
          {children}
        </Tabs.Panel>
      ))}
      {selected === null && <div className="kh-lecture-panel">{children}</div>}
    </Tabs>
  );
}
