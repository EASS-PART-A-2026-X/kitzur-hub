/**
 * One lecture on the lectures page: a rounded card, the whole of it a link to the lecture.
 */
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Lecture } from "../api/types";
import { ROUTES } from "../config/constants";
import { formatNumericDate } from "../lib/dates";
import { dirOf } from "../lib/text";

/** Card numbers are zero-padded to two digits, like the rest of the app's lecture numbering. */
const NUMBER_DIGITS = 2;

/**
 * Render a lecture card.
 *
 * @param props The lecture and its position in the course (from 1).
 * @returns The card.
 */
export function LectureCard({ lecture, number }: { lecture: Lecture; number: number }) {
  const { t } = useTranslation();
  return (
    <Link to={ROUTES.lecture(lecture.course_id, lecture.id)} className="kh-lecture-card">
      <span className="kh-num kh-lecture-card-num">
        {String(number).padStart(NUMBER_DIGITS, "0")}
      </span>
      <span className="kh-lecture-card-title" dir={dirOf(lecture.title)}>
        {lecture.title}
      </span>
      <span className="kh-lecture-card-date">
        {lecture.held_on ? (
          <span className="kh-num">{formatNumericDate(lecture.held_on, true)}</span>
        ) : (
          t("lectures.noDate")
        )}
      </span>
    </Link>
  );
}
