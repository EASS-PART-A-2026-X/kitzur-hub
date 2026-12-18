/**
 * Sidebar button that switches between the light and the dark scheme.
 */
import { Tooltip, useComputedColorScheme, useMantineColorScheme } from "@mantine/core";
import { IconMoon, IconSun } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE } from "../../config/constants";
import { COLOR_SCHEME, RAIL_TOOLTIP_POSITION } from "../../config/shell";

/**
 * Render the theme switch, labelled with the scheme it switches to.
 *
 * @param props Whether the sidebar is a rail (label hidden, shown as a tooltip).
 * @returns The button.
 */
export function ThemeToggle({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation();
  const { setColorScheme } = useMantineColorScheme();
  const dark = useComputedColorScheme(COLOR_SCHEME.LIGHT) === COLOR_SCHEME.DARK;
  const label = dark ? t("theme.toLight") : t("theme.toDark");
  const SchemeIcon = dark ? IconSun : IconMoon;
  return (
    <Tooltip label={label} position={RAIL_TOOLTIP_POSITION} disabled={!collapsed}>
      <button
        type="button"
        className="kh-side-link kh-side-item kh-side-button"
        onClick={() => setColorScheme(dark ? COLOR_SCHEME.LIGHT : COLOR_SCHEME.DARK)}
      >
        <SchemeIcon size={ICON_SIZE.NAV} aria-hidden className="kh-side-icon" />
        <span className="kh-side-text">{label}</span>
      </button>
    </Tooltip>
  );
}
