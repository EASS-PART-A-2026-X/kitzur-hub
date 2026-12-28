/**
 * Sidebar button that switches between the light and the dark scheme.
 */
import { useComputedColorScheme, useMantineColorScheme } from "@mantine/core";
import { IconMoon, IconSun } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { COLOR_SCHEME } from "../../config/shell";
import { SideButton } from "./SideButton";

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
  return (
    <SideButton
      icon={dark ? IconSun : IconMoon}
      label={dark ? t("theme.toLight") : t("theme.toDark")}
      collapsed={collapsed}
      onClick={() => setColorScheme(dark ? COLOR_SCHEME.LIGHT : COLOR_SCHEME.DARK)}
    />
  );
}
