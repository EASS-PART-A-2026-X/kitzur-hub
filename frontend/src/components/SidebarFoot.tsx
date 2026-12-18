/**
 * Bottom of every side column: Zoom import, the AI mode switch, system status and theme switch.
 */
import { IconActivityHeartbeat, IconVideo } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { ROUTES } from "../config/constants";
import { AIModeToggle } from "./AIModeToggle";
import { SideLink } from "./sidebar/SideLink";
import { ThemeToggle } from "./sidebar/ThemeToggle";

/**
 * Render the side column's footer links, AI mode switch and theme switch.
 *
 * @param props Whether the sidebar is collapsed to an icon rail.
 * @returns The footer.
 */
export function SidebarFoot({ collapsed = false }: { collapsed?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="kh-side-foot">
      <SideLink
        to={ROUTES.zoomImport}
        icon={IconVideo}
        label={t("nav.importZoom")}
        collapsed={collapsed}
      />
      <AIModeToggle />
      <SideLink
        to={ROUTES.status}
        icon={IconActivityHeartbeat}
        label={t("status.navLink")}
        collapsed={collapsed}
      />
      <ThemeToggle collapsed={collapsed} />
    </div>
  );
}
