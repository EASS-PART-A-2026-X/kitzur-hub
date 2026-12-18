/**
 * Control Center side column: centered logo, "my courses", the course switcher and the shared footer.
 */
import { useTranslation } from "react-i18next";
import { NavLink } from "react-router";
import type { Course } from "../api/types";
import { ROUTES } from "../config/constants";
import { CourseSwitcher } from "./CourseSwitcher";
import { SidebarFoot } from "./SidebarFoot";
import { SidebarLogo } from "./sidebar/SidebarLogo";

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
      <div className="kh-side-head">
        <SidebarLogo />
      </div>
      <div className="kh-side-course">
        <NavLink to={ROUTES.home} end className="kh-side-label kh-side-home">
          {t("nav.myCourses")}
        </NavLink>
        <CourseSwitcher courses={courses} />
      </div>
      <SidebarFoot />
    </nav>
  );
}
