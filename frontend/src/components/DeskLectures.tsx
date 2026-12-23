/**
 * The Desk's lecture table: every lecture of the course with a link to open it.
 */
import { Button, VisuallyHidden } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconPlus } from "@tabler/icons-react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Lecture } from "../api/types";
import { ICON_SIZE, ROUTES, SKELETON_ROWS } from "../config/constants";
import { LECTURE_INDEX_DIGITS } from "../config/desk";
import { formatNumericDate } from "../lib/dates";
import { formatClock } from "../lib/format";
import { dirOf } from "../lib/text";
import { AddLectureModal } from "./AddLectureModal";
import { QueryState } from "./QueryState";

interface DeskLecturesProps {
  /** The open course. */
  courseId: number;
  /** The course's lectures. */
  lectures: UseQueryResult<Lecture[]>;
}

/**
 * Render the lecture table with its "add lecture" and "import from Zoom" actions.
 *
 * @param props The course and its lectures.
 * @returns The lectures section.
 */
export function DeskLectures({ courseId, lectures }: DeskLecturesProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const [adding, add] = useDisclosure(false);

  return (
    <section className="kh-desk-block" aria-labelledby={headingId}>
      <div className="kh-section-head">
        <h2 id={headingId} className="kh-block-title">
          {t("desk.lecturesHeading")}
        </h2>
        <div className="kh-desk-actions">
          <Link to={ROUTES.zoomImport} className="kh-text-link">
            {t("nav.importZoom")}
          </Link>
          <Button
            variant="subtle"
            size="compact-sm"
            leftSection={<IconPlus size={ICON_SIZE.MENU} aria-hidden />}
            onClick={add.open}
          >
            {t("nav.addLecture")}
          </Button>
        </div>
      </div>
      <QueryState
        query={lectures}
        skeletonRows={SKELETON_ROWS.LIST}
        empty={t("desk.lecturesEmpty")}
      >
        {(items) => (
          <table className="kh-table">
            <thead>
              <tr>
                <th scope="col">{t("desk.lectureColumns.index")}</th>
                <th scope="col">{t("desk.lectureColumns.topic")}</th>
                <th scope="col">
                  <VisuallyHidden>{t("desk.openLectureShort")}</VisuallyHidden>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((lecture, index) => (
                <tr key={lecture.id}>
                  <td>
                    <span className="kh-num kh-muted">
                      {String(index + 1).padStart(LECTURE_INDEX_DIGITS, "0")}
                    </span>
                  </td>
                  <td>
                    <span className="kh-lecture-title" dir={dirOf(lecture.title)}>
                      {lecture.title}
                    </span>
                    <span className="kh-facts kh-muted kh-small">
                      {lecture.held_on && (
                        <span>
                          <span className="kh-num">{formatNumericDate(lecture.held_on, true)}</span>
                        </span>
                      )}
                      <span>
                        <span className="kh-num">{formatClock(lecture.duration_sec)}</span>
                      </span>
                      <span>{t(lecture.analyzed ? "desk.analyzed" : "desk.notAnalyzed")}</span>
                    </span>
                  </td>
                  <td>
                    <Link to={ROUTES.lecture(courseId, lecture.id)} className="kh-text-link">
                      {t("desk.openLectureShort")}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </QueryState>
      <AddLectureModal courseId={courseId} opened={adding} onClose={add.close} />
    </section>
  );
}
