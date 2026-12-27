/**
 * Bottom of every side column: Zoom import, the AI mode switch, system status and theme switch.
 */
import { IconActivityHeartbeat, IconBrandZoom } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { ROUTES } from "../config/constants";
import { COURSE_ZOOM_IMPORT } from "../config/zoomHandoff";
import { AIModeToggle } from "./AIModeToggle";
import { SideLink } from "./sidebar/SideLink";
import { ThemeToggle } from "./sidebar/ThemeToggle";

/**
 * Render the side column's footer links, AI mode switch and theme switch.
 *
 * @param props The open course, so its Zoom import keeps the course menu, whether the sidebar is
 *   collapsed to an icon rail and an optional navigation hook.
 * @returns The footer.
 */
export function SidebarFoot({
  courseId,
  collapsed = false,
  onNavigate,
}: {
  courseId?: number;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="kh-side-foot">
      <SideLink
        to={courseId === undefined ? ROUTES.zoomImport : COURSE_ZOOM_IMPORT.path(courseId)}
        icon={IconBrandZoom}
        label={t("nav.importZoom")}
        collapsed={collapsed}
        onNavigate={onNavigate}
      />
      <AIModeToggle />
      <SideLink
        to={ROUTES.status}
        icon={IconActivityHeartbeat}
        label={t("status.navLink")}
        collapsed={collapsed}
        onNavigate={onNavigate}
      />
      <ThemeToggle collapsed={collapsed} />
    </div>
  );
}
