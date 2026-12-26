/**
 * One sidebar link: an icon and a label, with the label as a tooltip once the rail is collapsed.
 */
import { Tooltip } from "@mantine/core";
import type { Icon } from "@tabler/icons-react";
import { NavLink } from "react-router";
import { ICON_SIZE } from "../../config/constants";
import { RAIL_TOOLTIP_POSITION } from "../../config/shell";

interface SideLinkProps {
  /** Where the link goes. */
  to: string;
  /** Icon shown before the label, and alone in the rail. */
  icon: Icon;
  /** Visible label, and the link's accessible name in the rail. */
  label: string;
  /** Mark the link current only on this exact URL, not on the pages below it. */
  end?: boolean;
  /** The sidebar is a rail: the label is hidden and becomes a tooltip. */
  collapsed: boolean;
  /** Optional callback invoked on click, e.g. to close the phone Drawer. */
  onNavigate?: () => void;
}

/**
 * Render a sidebar link.
 *
 * @param props Target, icon, label, matching mode and the rail state.
 * @returns The link.
 */
export function SideLink({ to, icon: LinkIcon, label, end, collapsed, onNavigate }: SideLinkProps) {
  return (
    <Tooltip label={label} position={RAIL_TOOLTIP_POSITION} disabled={!collapsed}>
      <NavLink to={to} end={end} className="kh-side-link kh-side-item" onClick={onNavigate}>
        <LinkIcon size={ICON_SIZE.NAV} aria-hidden className="kh-side-icon" />
        <span className="kh-side-text">{label}</span>
      </NavLink>
    </Tooltip>
  );
}
