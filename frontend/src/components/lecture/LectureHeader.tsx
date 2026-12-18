/**
 * A lecture's title block: its facts, its title and a settings gear with the lecture's actions.
 */
import { ActionIcon, Menu } from "@mantine/core";
import {
  IconFileText,
  IconPencil,
  IconRefresh,
  IconSettings,
  IconTrash,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { LectureDetail } from "../../api/types";
import { ICON_SIZE } from "../../config/constants";
import { formatLocal } from "../../lib/dates";
import { formatClock } from "../../lib/format";
import { dirOf } from "../../lib/text";

/** A short pop keeps the menu feeling attached to the gear without slowing the user down. */
const MENU_TRANSITION_MS = 150;

const MENU_TRANSITION = { transition: "pop", duration: MENU_TRANSITION_MS } as const;

/** The Analyze action, once the lecture's analysis state is known. */
interface AnalyzeAction {
  /** The lecture has a saved analysis, so the action runs it again. */
  analyzed: boolean;
  /** An analysis is running or being started. */
  working: boolean;
  onClick: () => void;
}

interface LectureHeaderProps {
  lecture: LectureDetail;
  /** The Analyze action, or null while the analysis is loading. */
  analyze: AnalyzeAction | null;
  onEdit: () => void;
  onDelete: () => void;
  onOpenTranscript: () => void;
}

/**
 * Date, length and block count over the title, with a gear menu for edit, delete, re-summarize
 * and the full transcript.
 *
 * @param props The lecture, its Analyze action and the menu handlers.
 * @returns The header.
 */
export function LectureHeader({
  lecture,
  analyze,
  onEdit,
  onDelete,
  onOpenTranscript,
}: LectureHeaderProps) {
  const { t, i18n } = useTranslation();
  return (
    <header className="kh-title-block">
      <p className="kh-meta kh-figures">
        {lecture.held_on ? formatLocal(lecture.held_on, i18n.language) : t("lectures.noDate")}
        {" · "}
        <span className="kh-ts">{formatClock(lecture.duration_sec)}</span>
        {" · "}
        {t("lectures.segments", { count: lecture.segment_count })}
      </p>
      <div className="kh-lecture-title-row">
        <h1 dir={dirOf(lecture.title)}>{lecture.title}</h1>
        <Menu position="bottom-end" transitionProps={MENU_TRANSITION}>
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={t("lectures.settingsLabel", { title: lecture.title })}
            >
              <IconSettings size={ICON_SIZE.NAV} aria-hidden />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconPencil size={ICON_SIZE.MENU} />} onClick={onEdit}>
              {t("common.edit")}
            </Menu.Item>
            <Menu.Item
              color="red"
              leftSection={<IconTrash size={ICON_SIZE.MENU} />}
              onClick={onDelete}
            >
              {t("common.delete")}
            </Menu.Item>
            <Menu.Divider />
            {analyze?.analyzed && (
              <Menu.Item
                leftSection={<IconRefresh size={ICON_SIZE.MENU} />}
                disabled={analyze.working}
                onClick={analyze.onClick}
              >
                {t("lectureAnalysis.reanalyze")}
              </Menu.Item>
            )}
            <Menu.Item
              leftSection={<IconFileText size={ICON_SIZE.MENU} />}
              onClick={onOpenTranscript}
            >
              {t("lectureAnalysis.viewTranscript")}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
    </header>
  );
}
