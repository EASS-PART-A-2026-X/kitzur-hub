/**
 * One row of icon and text tabs on a lecture page (Summary, Ask, and Exercise) with the open mode's panel.
 */
import { Tabs } from "@mantine/core";
import { IconCards, IconFileText, IconMessageQuestion } from "@tabler/icons-react";
import type { ReactNode, Ref } from "react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE, LECTURE_TAB, type LectureTab } from "../../config/constants";

/** The three lecture modes, in page order, asking a question featured. The transcript stays in the settings gear. */
const MODES = [
  {
    tab: LECTURE_TAB.ANALYSIS,
    label: "lectureAnalysis.tabs.analysis",
    Icon: IconFileText,
    featured: false,
  },
  {
    tab: LECTURE_TAB.ASK,
    label: "lectureAnalysis.tabs.ask",
    Icon: IconMessageQuestion,
    featured: true,
  },
  {
    tab: LECTURE_TAB.EXERCISE,
    label: "lectureAnalysis.tabs.exercise",
    Icon: IconCards,
    featured: false,
  },
] as const;

interface LectureModeBoxesProps {
  /** The tabs with their panel, for scrolling to them. */
  ref?: Ref<HTMLDivElement>;
  /** Currently active lecture mode. */
  activeTab: LectureTab;
  /** Switch to the chosen mode. */
  onSelect: (mode: LectureTab) => void;
  /** The active mode's content. */
  children: ReactNode;
}

/**
 * Tabs for a lecture, with a gold underline on the active tab, above the active panel.
 *
 * Developer note: the transcript opens from the settings gear and has no tab, so it selects none
 * and its panel is a plain block. The other panels stay in the page empty, because every tab
 * names its panel in `aria-controls`.
 *
 * @param props Optional ref, active mode, selection callback and the active mode's content.
 * @returns The tablist of lecture modes and the active panel.
 */
export function LectureModeBoxes({ ref, activeTab, onSelect, children }: LectureModeBoxesProps) {
  const { t } = useTranslation();
  const selected = MODES.find(({ tab }) => tab === activeTab)?.tab ?? null;

  /** Open the mode of a clicked or arrowed-to tab. @param value The tab's value. */
  const select = (value: string | null) => {
    const mode = MODES.find(({ tab }) => tab === value);
    if (mode) onSelect(mode.tab);
  };

  return (
    <Tabs
      ref={ref}
      value={selected}
      onChange={select}
      keepMounted={false}
      unstyled
      className="kh-page kh-lecture-modes"
    >
      <Tabs.List className="kh-lecture-tabs" aria-label={t("lectureAnalysis.tabsLabel")}>
        {MODES.map(({ tab, label, Icon, featured }) => (
          <Tabs.Tab
            key={tab}
            value={tab}
            className="kh-lecture-tab"
            data-featured={featured || undefined}
            leftSection={<Icon size={ICON_SIZE.NAV} aria-hidden />}
          >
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
