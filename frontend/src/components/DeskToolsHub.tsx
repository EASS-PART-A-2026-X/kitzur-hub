/**
 * The course Desk's rectangular quick-action tiles: one dashboard button per course section
 * (lectures, ask, practice, exams, tasks, materials).
 */
import {
  type Icon,
  IconCards,
  IconChecklist,
  IconFileCertificate,
  IconFiles,
  IconMessageQuestion,
  IconPresentation,
} from "@tabler/icons-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ICON_SIZE, ROUTES } from "../config/constants";

interface DeskToolsHubProps {
  /** Open course id. */
  courseId: number;
  /** Number of lectures in the course. */
  lectureCount: number;
  /** Number of open tasks in the course. */
  openTaskCount: number;
}

interface ToolTile {
  /** Stable React key. */
  key: string;
  /** Route target. */
  to: string;
  /** Section icon (matches the sidebar). */
  icon: Icon;
  /** Tile title. */
  label: string;
  /** Short muted count or hint under the title. */
  meta: string;
}

/**
 * Render the course's rectangular section tiles so the Desk acts as a true dashboard.
 *
 * @param props Course id and live counts for lectures and open tasks.
 * @returns The tools hub section.
 */
export function DeskToolsHub({ courseId, lectureCount, openTaskCount }: DeskToolsHubProps) {
  const { t } = useTranslation();
  const headingId = useId();

  const tiles: ToolTile[] = [
    {
      key: "lectures",
      to: ROUTES.lectures(courseId),
      icon: IconPresentation,
      label: t("nav.lectures"),
      meta:
        lectureCount > 0
          ? t("home.lectures", { count: lectureCount })
          : t("desk.toolsHints.lecturesEmpty"),
    },
    {
      key: "ask",
      to: ROUTES.section(courseId, "ask"),
      icon: IconMessageQuestion,
      label: t("nav.sections.ask"),
      meta: t("desk.toolsHints.ask"),
    },
    {
      key: "practice",
      to: ROUTES.section(courseId, "practice"),
      icon: IconCards,
      label: t("nav.sections.practice"),
      meta: t("desk.toolsHints.practice"),
    },
    {
      key: "exams",
      to: ROUTES.section(courseId, "exams"),
      icon: IconFileCertificate,
      label: t("nav.sections.exams"),
      meta: t("desk.toolsHints.exams"),
    },
    {
      key: "tasks",
      to: ROUTES.section(courseId, "tasks"),
      icon: IconChecklist,
      label: t("nav.sections.tasks"),
      meta:
        openTaskCount > 0
          ? t("home.openTasks", { count: openTaskCount })
          : t("desk.toolsHints.tasksEmpty"),
    },
    {
      key: "materials",
      to: ROUTES.section(courseId, "materials"),
      icon: IconFiles,
      label: t("nav.sections.materials"),
      meta: t("desk.toolsHints.materials"),
    },
  ];

  return (
    <section className="kh-desk-block" aria-labelledby={headingId}>
      <h2 id={headingId} className="kh-block-title">
        {t("desk.toolsHeading")}
      </h2>
      <ul className="kh-tools kh-stagger-grid">
        {tiles.map((tile) => {
          const TileIcon = tile.icon;
          return (
            <li key={tile.key}>
              <Link to={tile.to} className="kh-tool">
                <span className="kh-tool-top">
                  <TileIcon size={ICON_SIZE.NAV} className="kh-tool-icon" aria-hidden />
                  <span className="kh-tool-label">{tile.label}</span>
                </span>
                <span className="kh-tool-meta">{tile.meta}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
