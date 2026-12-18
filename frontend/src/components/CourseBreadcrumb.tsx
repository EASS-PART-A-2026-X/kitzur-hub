/**
 * Breadcrumb above a course sub-page: a link back to the course desk and the current section.
 */
import { IconChevronRight } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link, matchPath, useLocation } from "react-router";
import type { Course } from "../api/types";
import {
  COURSE_SECTIONS,
  type CourseSection,
  ICON_SIZE,
  ROUTE_PATTERNS,
  ROUTES,
} from "../config/constants";
import { dirOf } from "../lib/text";

/** Full pattern of a lecture page, so the breadcrumb matches the same paths as the router. */
const LECTURE_PATTERN = `${ROUTE_PATTERNS.course}/${ROUTE_PATTERNS.lecture}`;

/**
 * Tell whether a URL segment names a course section.
 *
 * @param segment The first path segment under the course.
 * @returns True when it is one of `COURSE_SECTIONS`.
 */
function isCourseSection(segment: string): segment is CourseSection {
  return COURSE_SECTIONS.some((section) => section === segment);
}

/**
 * Render the "course / section" trail for the current course sub-route.
 *
 * @param props The open course.
 * @returns The breadcrumb navigation.
 */
export function CourseBreadcrumb({ course }: { course: Course }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const coursePath = ROUTES.course(course.id);
  // Nested routes (an exam attempt) belong to their section, so only the first segment counts.
  const [segment = ""] = pathname.slice(coursePath.length).split("/").filter(Boolean);
  let label: string | null = null;
  if (isCourseSection(segment)) label = t(`nav.sections.${segment}`);
  else if (matchPath(LECTURE_PATTERN, pathname)) label = t("nav.lectures");

  return (
    <nav className="kh-breadcrumb" aria-label={t("nav.breadcrumb")}>
      <Link to={coursePath} className="kh-breadcrumb-back" title={t("nav.backToCourse")}>
        <IconChevronRight size={ICON_SIZE.TEXT} aria-hidden />
        <span className="kh-truncate" dir={dirOf(course.name)}>
          {course.name}
        </span>
      </Link>
      {label && (
        <>
          <span className="kh-breadcrumb-sep" aria-hidden>
            /
          </span>
          <span className="kh-breadcrumb-current" aria-current="page">
            {label}
          </span>
        </>
      )}
    </nav>
  );
}
