/**
 * The name of the open page inside a course, read from the URL alone.
 */
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { COURSE_SECTIONS, type CourseSection, ROUTE_PATTERNS, ROUTES } from "../config/constants";
import { COURSE_ZOOM_IMPORT } from "../config/zoomHandoff";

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
 * Name the open course page.
 *
 * @param courseId The open course.
 * @returns The page's name, or null on the desk and on unknown pages.
 */
export function useSectionLabel(courseId: number): string | null {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  // Nested routes (a lecture, an exam attempt) belong to their section, so only the first segment counts.
  const [segment = ""] = pathname.slice(ROUTES.course(courseId).length).split("/").filter(Boolean);
  if (isCourseSection(segment)) return t(`nav.sections.${segment}`);
  if (segment === ROUTE_PATTERNS.lectures) return t("nav.lectures");
  if (pathname === COURSE_ZOOM_IMPORT.path(courseId)) return t("nav.importZoom");
  return null;
}
