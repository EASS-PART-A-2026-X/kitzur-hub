/**
 * Course side column: app name, course switcher, desk link, lecture list and section links.
 */
import { Menu, UnstyledButton } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconChevronDown, IconPlus } from "@tabler/icons-react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useEffect, useId } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import type { Course, Lecture } from "../api/types";
import { COURSE_SECTIONS, ICON_SIZE, ROUTES, SKELETON_ROWS } from "../config/constants";
import { dirOf } from "../lib/text";
import { AddLectureModal } from "./AddLectureModal";
import { CourseFormModal } from "./CourseFormModal";
import { QueryState } from "./QueryState";

interface CourseSidebarProps {
  /** The open course. */
  course: Course;
  /** Every course, for the switcher. */
  courses: Course[];
  /** The open course's lectures. */
  lectures: UseQueryResult<Lecture[]>;
}

/**
 * Render the side column of a course.
 *
 * @param props The open course, all courses and the lecture query.
 * @returns The navigation column.
 */
export function CourseSidebar({ course, courses, lectures }: CourseSidebarProps) {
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
      <Link to={ROUTES.home} className="kh-app-name">
        {t("app.name")}
      </Link>
      <p className="kh-side-label">{t("nav.myCourses")}</p>
      <CourseSwitcher course={course} courses={courses} />
      <NavLink to={ROUTES.course(course.id)} end className="kh-side-link">
        {t("nav.desk")}
      </NavLink>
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

      {/* On phones this part folds behind the toggle above, so the page is not pushed down. */}
      <div id={menuId} className="kh-side-more" data-open={menuOpen || undefined}>
        <p className="kh-side-label">{t("nav.lectures")}</p>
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
        <NavLink to={ROUTES.zoomImport} className="kh-side-link">
          {t("nav.importZoom")}
        </NavLink>

        <div className="kh-side-foot">
          {COURSE_SECTIONS.map((section) => (
            <NavLink key={section} to={ROUTES.section(course.id, section)} className="kh-side-link">
              {t(`nav.sections.${section}`)}
            </NavLink>
          ))}
          <NavLink to={ROUTES.status} className="kh-side-link">
            {t("status.navLink")}
          </NavLink>
        </div>
      </div>

      <AddLectureModal courseId={course.id} opened={adding} onClose={add.close} />
    </nav>
  );
}

/**
 * The open course as a menu button that lists the other courses and "new course".
 *
 * @param props The open course and every course.
 * @returns The switcher.
 */
function CourseSwitcher({ course, courses }: { course: Course; courses: Course[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [creating, create] = useDisclosure(false);
  const others = courses.filter((other) => other.id !== course.id);

  return (
    <>
      <Menu position="bottom-start" width="target">
        <Menu.Target>
          <UnstyledButton className="kh-switcher" aria-label={t("nav.switchCourse")}>
            <span className="kh-switcher-text">
              <span className="kh-truncate kh-strong" dir={dirOf(course.name)}>
                {course.name}
              </span>
              <span className="kh-switcher-code" dir={dirOf(course.code)}>
                {course.code}
              </span>
            </span>
            <IconChevronDown size={ICON_SIZE.TEXT} className="kh-switcher-chevron" aria-hidden />
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown>
          {others.map((other) => (
            <Menu.Item
              key={other.id}
              component={Link}
              to={ROUTES.course(other.id)}
              classNames={{ itemLabel: "kh-shrink" }}
            >
              <span className="kh-truncate" dir={dirOf(other.name)}>
                {other.name}
              </span>
            </Menu.Item>
          ))}
          {others.length > 0 && <Menu.Divider />}
          <Menu.Item leftSection={<IconPlus size={ICON_SIZE.MENU} />} onClick={create.open}>
            {t("nav.newCourse")}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      <CourseFormModal
        opened={creating}
        onClose={create.close}
        onSaved={(saved) => navigate(ROUTES.course(saved.id))}
      />
    </>
  );
}
