/**
 * Course side column: app name, course switcher, desk and section links, lecture list, and the
 * shared footer (Zoom import, AI mode, status).
 */
import { UnstyledButton } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import {
  type Icon,
  IconChevronDown,
  IconCircleCheck,
  IconFileText,
  IconFolder,
  IconLayoutGrid,
  IconPencil,
  IconSearch,
} from "@tabler/icons-react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useEffect, useId } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, useLocation } from "react-router";
import type { Course, Lecture } from "../api/types";
import {
  COURSE_SECTIONS,
  type CourseSection,
  ICON_SIZE,
  ROUTES,
  SKELETON_ROWS,
} from "../config/constants";
import { dirOf } from "../lib/text";
import { AddLectureModal } from "./AddLectureModal";
import { CourseSwitcher } from "./CourseSwitcher";
import { QueryState } from "./QueryState";
import { SidebarFoot } from "./SidebarFoot";
import { SidebarHead } from "./SidebarHead";

interface CourseSidebarProps {
  /** The open course. */
  course: Course;
  /** Every course, for the switcher. */
  courses: Course[];
  /** The open course's lectures. */
  lectures: UseQueryResult<Lecture[]>;
  /** A count shown beside a section link, such as open tasks. */
  counts: Partial<Record<CourseSection, number>>;
}

/** One icon per course section, beside its link. */
const SECTION_ICONS: Record<CourseSection, Icon> = {
  ask: IconSearch,
  tasks: IconCircleCheck,
  materials: IconFolder,
  practice: IconPencil,
  exams: IconFileText,
};

/**
 * Render the side column of a course.
 *
 * @param props The open course, all courses, the lecture query and section counts.
 * @returns The navigation column.
 */
export function CourseSidebar({ course, courses, lectures, counts }: CourseSidebarProps) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [adding, add] = useDisclosure(false);
  const [menuOpen, menu] = useDisclosure(false);
  const menuId = useId();

  // A link in the upload results or the folded menu navigates away; neither should stay open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: close only when the URL changes
  useEffect(() => {
    add.close();
    menu.close();
  }, [pathname]);

  return (
    <nav className="kh-side" aria-label={t("nav.label")}>
      <SidebarHead />
      <CourseSwitcher course={course} courses={courses} />
      <div className="kh-side-primary">
        <NavLink to={ROUTES.course(course.id)} end className="kh-side-link kh-side-nav">
          <IconLayoutGrid size={ICON_SIZE.TEXT} aria-hidden />
          <span className="kh-truncate">{t("nav.desk")}</span>
        </NavLink>
        {COURSE_SECTIONS.map((section) => {
          const SectionIcon = SECTION_ICONS[section];
          return (
            <NavLink
              key={section}
              to={ROUTES.section(course.id, section)}
              className="kh-side-link kh-side-nav"
            >
              <SectionIcon size={ICON_SIZE.TEXT} aria-hidden />
              <span className="kh-truncate">{t(`nav.sections.${section}`)}</span>
              {Boolean(counts[section]) && (
                <span className="kh-num kh-side-count">{counts[section]}</span>
              )}
            </NavLink>
          );
        })}
      </div>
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

      {/* On phones the lecture list folds behind the toggle above, so the page is not pushed down. */}
      <div id={menuId} className="kh-side-more" data-open={menuOpen || undefined}>
        <p className="kh-side-label kh-side-heading">
          {t("nav.lectures")}
          {lectures.data && <span className="kh-num">{lectures.data.length}</span>}
        </p>
        <QueryState query={lectures} skeletonRows={SKELETON_ROWS.LIST} empty={t("lectures.empty")}>
          {(items) => (
            <ol className="kh-side-list">
              {items.map((lecture, index) => (
                <li key={lecture.id}>
                  <NavLink
                    to={ROUTES.lecture(course.id, lecture.id)}
                    className="kh-side-link kh-lecture-link"
                  >
                    <span className="kh-num">{String(index + 1).padStart(2, "0")}</span>
                    <span className="kh-truncate" dir={dirOf(lecture.title)}>
                      {lecture.title}
                    </span>
                  </NavLink>
                </li>
              ))}
            </ol>
          )}
        </QueryState>
        <UnstyledButton className="kh-side-link" onClick={add.open}>
          {t("nav.addLecture")}
        </UnstyledButton>

        <SidebarFoot />
      </div>

      <AddLectureModal courseId={course.id} opened={adding} onClose={add.close} />
    </nav>
  );
}
