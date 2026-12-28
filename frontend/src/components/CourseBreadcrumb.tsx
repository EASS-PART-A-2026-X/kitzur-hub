/**
 * Breadcrumb above a course sub-page: a link back to the course desk, the current section and, on
 * a page with inner screens, the open screen.
 */
import { UnstyledButton } from "@mantine/core";
import { IconChevronRight } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Course } from "../api/types";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { useSectionLabel } from "../hooks/useSectionLabel";
import { dirOf } from "../lib/text";

/** A screen opened inside a section, such as the practice setup. */
interface BreadcrumbStep {
  label: string;
  /** Return to the section's first screen. */
  onBack: () => void;
}

interface CourseBreadcrumbProps {
  course: Course;
  step?: BreadcrumbStep | null;
}

/**
 * Render the "course / section / step" trail for the current course sub-route.
 *
 * @param props The open course and the open inner screen, if any.
 * @returns The breadcrumb navigation.
 */
export function CourseBreadcrumb({ course, step }: CourseBreadcrumbProps) {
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
          {step ? (
            <UnstyledButton className="kh-breadcrumb-section" onClick={step.onBack}>
              {label}
            </UnstyledButton>
          ) : (
            <span className="kh-breadcrumb-current" aria-current="page">
              {label}
            </span>
          )}
        </>
      )}
      {step && (
        <>
          <span aria-hidden>/</span>
          <span className="kh-breadcrumb-current" aria-current="page">
            {step.label}
          </span>
        </>
      )}
    </nav>
  );
}
