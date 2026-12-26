/**
 * Control Center side column: centered logo, "my courses", the course switcher and the shared
 * footer. On phones a sticky 56px bar with the product name opens the same navigation in a Drawer.
 */
import { useDisclosure } from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import { NavLink } from "react-router";
import type { Course } from "../api/types";
import { ROUTES } from "../config/constants";
import { SidebarFoot } from "./SidebarFoot";
import { CourseSwitcher } from "./sidebar/CourseSwitcher";
import { MobileNavBar } from "./sidebar/MobileNavBar";
import { NewCourseModal } from "./sidebar/NewCourseModal";
import { SidebarLogo } from "./sidebar/SidebarLogo";

interface HomeNavBodyProps {
  /** Every course, for the switcher. */
  courses: Course[];
  /** Open the "new course" form. */
  onCreate: () => void;
  /** Close the phone Drawer when a link is activated. */
  onNavigate?: () => void;
}

/**
 * Shared Control Center navigation content for both desktop column and phone Drawer.
 *
 * @param props All courses, the "new course" action and an optional navigation callback.
 * @returns The navigation items.
 */
function HomeNavBody({ courses, onCreate, onNavigate }: HomeNavBodyProps) {
  const { t } = useTranslation();
  return (
    <>
      <div className="kh-side-head">
        <SidebarLogo onNavigate={onNavigate} />
      </div>
      <div className="kh-side-course">
        <NavLink to={ROUTES.home} end className="kh-side-label kh-side-home" onClick={onNavigate}>
          {t("nav.myCourses")}
        </NavLink>
        <CourseSwitcher courses={courses} onCreate={onCreate} />
      </div>
      <SidebarFoot onNavigate={onNavigate} />
    </>
  );
}

/**
 * Render the side column of the Control Center (desktop) and its sticky bar + Drawer (phones).
 *
 * @param props Every course, for the switcher.
 * @returns The phone bar, Drawer and desktop navigation column.
 */
export function HomeSidebar({ courses }: { courses: Course[] }) {
  const { t } = useTranslation();
  const navLabel = t("home.navLabel");
  const [creating, create] = useDisclosure(false);
  return (
    <>
      <MobileNavBar
        title={t("app.name")}
        menuLabel={navLabel}
        navLabel={navLabel}
        covered={creating}
        renderNav={(onNavigate) => (
          <HomeNavBody courses={courses} onCreate={create.open} onNavigate={onNavigate} />
        )}
      />
      <nav className="kh-side" aria-label={navLabel}>
        <HomeNavBody courses={courses} onCreate={create.open} />
      </nav>
      <NewCourseModal opened={creating} onClose={create.close} />
    </>
  );
}
