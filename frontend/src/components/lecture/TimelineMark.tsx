/**
 * One gold exam-hint mark on the lecture timeline bar, or a menu button when neighbouring hints
 * are grouped so touch targets never overlap.
 */
import { Menu, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { RadarHit } from "../../api/types";
import { MENU_TRANSITION } from "../../config/menu";
import { formatClock } from "../../lib/format";
import type { TimelineMarkGroup } from "../../lib/lectureTimeline";
import { dirOf } from "../../lib/text";

interface TimelineMarkProps {
  /** One hit or a cluster of close hits at this position on the bar. */
  group: TimelineMarkGroup;
  /** Open the transcript snippet for the chosen exam hint. */
  onSelectHit: (hit: RadarHit) => void;
}

/**
 * Gold timeline mark button: opens the hint directly when alone, or opens a menu of the grouped
 * hints when several sit too close to tap apart.
 *
 * @param props The mark group and selection callback.
 * @returns The mark button (wrapped in a menu when grouped).
 */
export function TimelineMark({ group, onSelectHit }: TimelineMarkProps) {
  const { t } = useTranslation();

  if (group.hits.length === 1) {
    const [hit] = group.hits;
    const time = formatClock(hit.start_sec);
    const label = t("lectureAnalysis.timeline.markLabel", { topic: hit.topic, time });
    return (
      <UnstyledButton
        type="button"
        className="kh-lbar-mark"
        ms={`${group.centerPct}%`}
        aria-label={label}
        title={`${time} · ${hit.topic}`}
        onClick={() => onSelectHit(hit)}
      >
        <span className="kh-lbar-mark-pin" aria-hidden />
      </UnstyledButton>
    );
  }

  const time = formatClock(group.startSec);
  const label = t("lectureAnalysis.timeline.groupLabel", { count: group.hits.length, time });
  return (
    <Menu position="bottom" transitionProps={MENU_TRANSITION}>
      <Menu.Target>
        <UnstyledButton
          type="button"
          className="kh-lbar-mark"
          ms={`${group.centerPct}%`}
          data-grouped="true"
          aria-label={label}
          title={label}
        >
          <span className="kh-lbar-mark-pin kh-lbar-mark-count" aria-hidden>
            {group.hits.length}
          </span>
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        {group.hits.map((hit) => (
          <Menu.Item key={hit.id} className="kh-lbar-menu-item" onClick={() => onSelectHit(hit)}>
            <span className="kh-ts">{formatClock(hit.start_sec)}</span>
            {" · "}
            <span dir={dirOf(hit.topic)}>{hit.topic}</span>
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}
