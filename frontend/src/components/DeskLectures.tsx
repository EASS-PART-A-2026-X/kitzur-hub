/**
 * The Desk's lecture table: every lecture of the course, each row opening it.
 */
import { useDisclosure } from "@mantine/hooks";
import type { UseQueryResult } from "@tanstack/react-query";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Lecture } from "../api/types";
import { ROUTES, SKELETON_ROWS } from "../config/constants";
import { LECTURE_INDEX_DIGITS } from "../config/desk";
import { formatDate } from "../lib/dates";
import { formatClock } from "../lib/format";
import { dirOf } from "../lib/text";
import { AddLectureModal } from "./AddLectureModal";
import { LectureActions } from "./LectureActions";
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
 * Developer note: the title link stretches over its whole row through CSS, so a click anywhere
 * opens the lecture while screen readers hear one link per lecture, named after it.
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
        <LectureActions courseId={courseId} onAdd={add.open} />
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
                    <Link
                      to={ROUTES.lecture(courseId, lecture.id)}
                      className="kh-lecture-title"
                      dir={dirOf(lecture.title)}
                    >
                      {lecture.title}
                    </Link>
                    <span className="kh-facts kh-muted kh-small">
                      {lecture.held_on && (
                        <span>
                          <span className="kh-num">{formatDate(lecture.held_on)}</span>
                        </span>
                      )}
                      <span>
                        <span className="kh-num">{formatClock(lecture.duration_sec)}</span>
                      </span>
                      <span>{t(lecture.analyzed ? "desk.analyzed" : "desk.notAnalyzed")}</span>
                    </span>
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
