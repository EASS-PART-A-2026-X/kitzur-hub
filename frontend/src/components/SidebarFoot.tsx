/**
 * Bottom of every side column: Zoom import, the AI mode switch and the system status.
 */
import { IconVideo } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { NavLink } from "react-router";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { AIModeToggle } from "./AIModeToggle";

/**
 * Render the side column's footer links and switch.
 *
 * @returns The footer.
 */
export function SidebarFoot() {
  const { t } = useTranslation();
  return (
    <div className="kh-side-foot">
      <NavLink to={ROUTES.zoomImport} className="kh-side-link kh-side-nav">
        <IconVideo size={ICON_SIZE.TEXT} aria-hidden />
        {t("nav.importZoom")}
      </NavLink>
      <AIModeToggle />
      <NavLink to={ROUTES.status} className="kh-side-link kh-side-nav">
        <span className="kh-status-dot" aria-hidden />
        {t("status.navLink")}
      </NavLink>
    </div>
  );
}
