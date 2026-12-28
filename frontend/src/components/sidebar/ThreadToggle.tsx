/**
 * Sidebar button that turns the passing background thread on and off.
 */
import { useReducedMotion } from "@mantine/hooks";
import { IconWaveSine } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useBackgroundThread } from "../../hooks/useLocalMemory";
import { SideButton } from "./SideButton";

/**
 * Render the thread switch, labelled with what a click does.
 *
 * @param props Whether the sidebar is a rail.
 * @returns The button, or nothing when reduced motion already keeps the thread off.
 */
export function ThreadToggle({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation();
  const { shown, toggle } = useBackgroundThread();
  if (useReducedMotion()) return null;
  return (
    <SideButton
      icon={IconWaveSine}
      label={shown ? t("shell.hideThread") : t("shell.showThread")}
      collapsed={collapsed}
      onClick={toggle}
    />
  );
}
