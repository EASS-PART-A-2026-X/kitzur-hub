/**
 * The Desk's tools hub: one tile per course section, so every tool is one click away.
 */
import {
  IconChecklist,
  IconFileCertificate,
  IconFolder,
  IconMessageQuestion,
  IconPencil,
  type TablerIcon,
} from "@tabler/icons-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { COURSE_SECTIONS, type CourseSection, ICON_SIZE, ROUTES } from "../config/constants";

/** The icon each course section shows on its tile. */
const SECTION_ICONS: Record<CourseSection, TablerIcon> = {
  ask: IconMessageQuestion,
  tasks: IconChecklist,
  materials: IconFolder,
  practice: IconPencil,
  exams: IconFileCertificate,
};

/**
 * Render a tile link for every course section.
 *
 * @param props The open course.
 * @returns The tools section.
 */
export function DeskToolsHub({ courseId }: { courseId: number }) {
  const { t } = useTranslation();
  const headingId = useId();

  return (
    <section className="kh-desk-block" aria-labelledby={headingId}>
      <h2 id={headingId} className="kh-block-title">
        {t("desk.toolsHeading")}
      </h2>
      <ul className="kh-tools">
        {COURSE_SECTIONS.map((section) => {
          const Icon = SECTION_ICONS[section];
          return (
            <li key={section}>
              <Link to={ROUTES.section(courseId, section)} className="kh-tool">
                <Icon size={ICON_SIZE.TEXT} className="kh-tool-icon" aria-hidden />
                <span>{t(`nav.sections.${section}`)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
