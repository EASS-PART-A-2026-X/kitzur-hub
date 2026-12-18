/**
 * The Control Center's course grid: a card per course and a "new course" card.
 */
import { UnstyledButton } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { Course } from "../api/types";
import { ICON_SIZE } from "../config/constants";
import { CourseCard } from "./CourseCard";

/**
 * Render every course as a card, then the button that creates one.
 *
 * @param props The courses and the "new course" action.
 * @returns The grid section.
 */
export function CourseGrid({ courses, onNew }: { courses: Course[]; onNew: () => void }) {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <section className="kh-home-block" aria-labelledby={headingId}>
      <h2 id={headingId} className="kh-block-title">
        {t("nav.myCourses")}
      </h2>
      <ul className="kh-course-grid">
        {courses.map((course) => (
          <li key={course.id}>
            <CourseCard course={course} />
          </li>
        ))}
        <li>
          <UnstyledButton className="kh-course-card kh-course-new" onClick={onNew}>
            <IconPlus size={ICON_SIZE.TEXT} aria-hidden />
            {t("courses.new")}
          </UnstyledButton>
        </li>
      </ul>
    </section>
  );
}
