/**
 * Course side column: centered logo, clickable "my courses", course switcher, desk and lectures
 * links, grouped section links, and the shared footer (Zoom import, AI mode, status, theme switch).
 * On desktop it collapses to an icon rail; on phones a sticky 56px bar opens it in a start Drawer.
 */
import { Tooltip } from "@mantine/core";
import { useDisclosure, useMediaQuery } from "@mantine/hooks";
import {
  type Icon,
  IconCards,
  IconChecklist,
  IconFileCertificate,
  IconFiles,
  IconLayoutDashboard,
  IconLayoutSidebarRightCollapse,
  IconLayoutSidebarRightExpand,
  IconMessageQuestion,
  IconPresentation,
} from "@tabler/icons-react";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { NavLink } from "react-router";
import type { Course } from "../api/types";
import { type CourseSection, ICON_SIZE, ROUTES } from "../config/constants";
import { RAIL_MEDIA_QUERY, RAIL_TOOLTIP_POSITION, SIDEBAR_SECTION_GROUPS } from "../config/shell";
import { useSidebarCollapsed } from "../hooks/useLocalMemory";
import { SidebarFoot } from "./SidebarFoot";
import { CourseSwitcher } from "./sidebar/CourseSwitcher";
import { MobileNavBar } from "./sidebar/MobileNavBar";
import { NewCourseModal } from "./sidebar/NewCourseModal";
import { SidebarLogo } from "./sidebar/SidebarLogo";
import { SideLink } from "./sidebar/SideLink";

/** The icon of each course section, shown before its label and alone in the rail. */
const SECTION_ICONS: Record<CourseSection, Icon> = {
  ask: IconMessageQuestion,
  tasks: IconChecklist,
  materials: IconFiles,
  practice: IconCards,
  exams: IconFileCertificate,
};

interface CourseSidebarProps {
  /** The open course's id: all the links need, so the menu works before the course loads. */
  courseId: number;
  /** The open course, once known. */
  course?: Course;
  /** Every course, for the switcher. */
  courses: Course[];
}

interface CourseNavBodyProps extends CourseSidebarProps {
  /** Whether links are shown as an icon-only rail. */
  rail: boolean;
  /** Open the "new course" form. */
  onCreate: () => void;
  /** Close the phone Drawer when a link is activated. */
  onNavigate?: () => void;
}

/**
 * Shared course navigation links and footer, rendered in the desktop column and the phone Drawer.
 *
 * @param props Course list, rail mode, "new course" action and optional navigation callback.
 * @returns The navigation items.
 */
function CourseNavBody({
  courseId,
  course,
  courses,
  rail,
  onCreate,
  onNavigate,
}: CourseNavBodyProps) {
  const { t } = useTranslation();
  return (
    <>
      <div className="kh-side-course">
        <NavLink to={ROUTES.home} end className="kh-side-label kh-side-home" onClick={onNavigate}>
          {t("nav.myCourses")}
        </NavLink>
        <CourseSwitcher course={course} courses={courses} rail={rail} onCreate={onCreate} />
      </div>
      <SideLink
        to={ROUTES.course(courseId)}
        end
        icon={IconLayoutDashboard}
        label={t("nav.desk")}
        collapsed={rail}
        onNavigate={onNavigate}
      />
      <SideLink
        to={ROUTES.lectures(courseId)}
        icon={IconPresentation}
        label={t("nav.lectures")}
        collapsed={rail}
        onNavigate={onNavigate}
      />
      {SIDEBAR_SECTION_GROUPS.map((group, index) => (
        <Fragment key={group.join()}>
          {index > 0 && <hr className="kh-side-divider" />}
          {group.map((section) => (
            <SideLink
              key={section}
              to={ROUTES.section(courseId, section)}
              icon={SECTION_ICONS[section]}
              label={t(`nav.sections.${section}`)}
              collapsed={rail}
              onNavigate={onNavigate}
            />
          ))}
        </Fragment>
      ))}
      <SidebarFoot courseId={courseId} collapsed={rail} onNavigate={onNavigate} />
    </>
  );
}

/**
 * Render the side column of a course (desktop) and its sticky bar + Drawer (phones).
 *
 * @param props The open course's id, the course itself once known, and all courses.
 * @returns The phone bar, Drawer and desktop navigation column.
 */
export function CourseSidebar({ courseId, course, courses }: CourseSidebarProps) {
  const { t } = useTranslation();
  const { collapsed, toggle } = useSidebarCollapsed();
  const [creating, create] = useDisclosure(false);
  // The stored choice outlives a switch to a phone, where the CSS ignores it; only a real rail
  // hides the labels, so only then do tooltips repeat them.
  const desktop = useMediaQuery(RAIL_MEDIA_QUERY);
  const rail = collapsed && desktop === true;
  const railLabel = collapsed ? t("nav.expand") : t("nav.collapse");
  const RailIcon = collapsed ? IconLayoutSidebarRightExpand : IconLayoutSidebarRightCollapse;

  return (
    <>
      <MobileNavBar
        {...(course ? { title: course.name } : { brand: true })}
        menuLabel={t("nav.menu")}
        navLabel={t("nav.label")}
        covered={creating}
        renderNav={(onNavigate) => (
          <>
            <div className="kh-side-head">
              <SidebarLogo onNavigate={onNavigate} />
            </div>
            <CourseNavBody
              courseId={courseId}
              course={course}
              courses={courses}
              rail={false}
              onCreate={create.open}
              onNavigate={onNavigate}
            />
          </>
        )}
      />
      <nav className="kh-side" aria-label={t("nav.label")} data-collapsed={collapsed || undefined}>
        <div className="kh-side-head">
          <SidebarLogo />
          <Tooltip label={railLabel} position={RAIL_TOOLTIP_POSITION} disabled={!rail}>
            <button
              type="button"
              className="kh-side-rail-toggle"
              aria-label={railLabel}
              onClick={toggle}
            >
              <RailIcon size={ICON_SIZE.NAV} aria-hidden />
            </button>
          </Tooltip>
        </div>
        <CourseNavBody
          courseId={courseId}
          course={course}
          courses={courses}
          rail={rail}
          onCreate={create.open}
        />
      </nav>
      <NewCourseModal opened={creating} onClose={create.close} />
    </>
  );
}
