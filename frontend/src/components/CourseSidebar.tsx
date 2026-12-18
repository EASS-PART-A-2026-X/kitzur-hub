/**
 * Course side column: centered logo, clickable "my courses", course switcher, desk and lectures
 * links, grouped section links, and the shared footer (Zoom import, AI mode, status, theme switch).
 * On desktop it collapses to an icon rail; on phones everything below the desk folds behind a toggle.
 */
import { Tooltip } from "@mantine/core";
import { useDisclosure, useMediaQuery } from "@mantine/hooks";
import {
  type Icon,
  IconCards,
  IconChecklist,
  IconChevronDown,
  IconFileCertificate,
  IconFiles,
  IconLayoutDashboard,
  IconLayoutSidebarRightCollapse,
  IconLayoutSidebarRightExpand,
  IconMessageQuestion,
  IconPresentation,
} from "@tabler/icons-react";
import { Fragment, useEffect, useId } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, useLocation } from "react-router";
import type { Course } from "../api/types";
import { type CourseSection, ICON_SIZE, ROUTES } from "../config/constants";
import { RAIL_MEDIA_QUERY, RAIL_TOOLTIP_POSITION, SIDEBAR_SECTION_GROUPS } from "../config/shell";
import { useSidebarCollapsed } from "../hooks/useLocalMemory";
import { SidebarFoot } from "./SidebarFoot";
import { CourseSwitcher } from "./sidebar/CourseSwitcher";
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
  /** The open course. */
  course: Course;
  /** Every course, for the switcher. */
  courses: Course[];
}

/**
 * Render the side column of a course.
 *
 * @param props The open course and all courses.
 * @returns The navigation column.
 */
export function CourseSidebar({ course, courses }: CourseSidebarProps) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [menuOpen, menu] = useDisclosure(false);
  const { collapsed, toggle } = useSidebarCollapsed();
  // The stored choice outlives a switch to a phone, where the CSS ignores it; only a real rail
  // hides the labels, so only then do tooltips repeat them.
  const desktop = useMediaQuery(RAIL_MEDIA_QUERY);
  const rail = collapsed && desktop === true;
  const menuId = useId();
  const railLabel = collapsed ? t("nav.expand") : t("nav.collapse");
  const RailIcon = collapsed ? IconLayoutSidebarRightExpand : IconLayoutSidebarRightCollapse;

  // A link in the folded menu navigates away; the menu should not stay open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: close only when the URL changes
  useEffect(() => {
    menu.close();
  }, [pathname]);

  return (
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
      <div className="kh-side-course">
        <NavLink to={ROUTES.home} end className="kh-side-label kh-side-home">
          {t("nav.myCourses")}
        </NavLink>
        <CourseSwitcher course={course} courses={courses} rail={rail} />
      </div>
      <SideLink
        to={ROUTES.course(course.id)}
        end
        icon={IconLayoutDashboard}
        label={t("nav.desk")}
        collapsed={rail}
      />
      <button
        type="button"
        className="kh-side-link kh-side-toggle"
        aria-expanded={menuOpen}
        aria-controls={menuId}
        onClick={menu.toggle}
      >
        {t("nav.menu")}
        <IconChevronDown size={ICON_SIZE.MENU} aria-hidden />
      </button>

      {/* On phones the section links fold behind the toggle above, so the page is not pushed down.
          The inner wrapper is the grid row that animates open; on desktop both add no box. */}
      <div id={menuId} className="kh-side-more" data-open={menuOpen || undefined}>
        <div className="kh-side-more-inner">
          <SideLink
            to={ROUTES.lectures(course.id)}
            icon={IconPresentation}
            label={t("nav.lectures")}
            collapsed={rail}
          />
          {SIDEBAR_SECTION_GROUPS.map((group, index) => (
            <Fragment key={group.join()}>
              {index > 0 && <hr className="kh-side-divider" />}
              {group.map((section) => (
                <SideLink
                  key={section}
                  to={ROUTES.section(course.id, section)}
                  icon={SECTION_ICONS[section]}
                  label={t(`nav.sections.${section}`)}
                  collapsed={rail}
                />
              ))}
            </Fragment>
          ))}

          <SidebarFoot collapsed={rail} />
        </div>
      </div>
    </nav>
  );
}
