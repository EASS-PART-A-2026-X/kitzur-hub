/**
 * Control Center side column: app name, "my courses", the course switcher and the shared footer.
 */
import { useTranslation } from "react-i18next";
import type { Course } from "../api/types";
import { CourseSwitcher } from "./CourseSwitcher";
import { SidebarFoot } from "./SidebarFoot";
import { SidebarHead } from "./SidebarHead";

/**
 * Render the side column of the Control Center.
 *
 * @param props Every course, for the switcher.
 * @returns The navigation column.
 */
export function HomeSidebar({ courses }: { courses: Course[] }) {
  const { t } = useTranslation();
  return (
    <nav className="kh-side" aria-label={t("home.navLabel")}>
      <SidebarHead />
      <CourseSwitcher courses={courses} />
      <SidebarFoot />
    </nav>
  );
}
