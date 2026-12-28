/**
 * An action in the sidebar footer: an icon with its label, or the icon alone in the rail.
 */
import { Tooltip } from "@mantine/core";
import type { TablerIcon } from "@tabler/icons-react";
import { ICON_SIZE } from "../../config/constants";
import { RAIL_TOOLTIP_POSITION } from "../../config/shell";

interface SideButtonProps {
  icon: TablerIcon;
  label: string;
  /** Whether the sidebar is a rail: the label is hidden and shown as a tooltip. */
  collapsed: boolean;
  onClick: () => void;
}

/**
 * Render one sidebar action.
 *
 * @param props The icon, label, rail state and action.
 * @returns The button.
 */
export function SideButton({ icon: ActionIcon, label, collapsed, onClick }: SideButtonProps) {
  return (
    <Tooltip label={label} position={RAIL_TOOLTIP_POSITION} disabled={!collapsed}>
      <button type="button" className="kh-side-link kh-side-item kh-side-button" onClick={onClick}>
        <ActionIcon size={ICON_SIZE.NAV} aria-hidden className="kh-side-icon" />
        <span className="kh-side-text">{label}</span>
      </button>
    </Tooltip>
  );
}
