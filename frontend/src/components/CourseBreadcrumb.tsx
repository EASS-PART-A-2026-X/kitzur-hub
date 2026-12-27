/**
 * Breadcrumb above a course sub-page: a link back to the course desk and the current section.
 */
import { IconChevronRight } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Course } from "../api/types";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { useSectionLabel } from "../hooks/useSectionLabel";
import { dirOf } from "../lib/text";

/**
 * Render the "course / section" trail for the current course sub-route.
 *
 * @param props The open course.
 * @returns The breadcrumb navigation.
 */
export function CourseBreadcrumb({ course }: { course: Course }) {
  const { t } = useTranslation();
  const label = useSectionLabel(course.id);

  return (
    <nav className="kh-breadcrumb" aria-label={t("nav.breadcrumb")}>
      <Link
        to={ROUTES.course(course.id)}
        className="kh-breadcrumb-back"
        title={t("nav.backToCourse")}
      >
        <IconChevronRight size={ICON_SIZE.TEXT} aria-hidden />
        <span className="kh-truncate" dir={dirOf(course.name)}>
          {course.name}
        </span>
      </Link>
      {label && (
        <>
          <span aria-hidden>/</span>
          <span className="kh-breadcrumb-current" aria-current="page">
            {label}
          </span>
        </>
      )}
    </nav>
  );
}
