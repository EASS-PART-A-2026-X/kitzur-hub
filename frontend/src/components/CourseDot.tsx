/**
 * A small dot in a course's colour, the mark that links a row or menu entry to its course card.
 */
import { courseTone } from "../lib/courseColor";

/**
 * Render a course's colour dot. It is decoration: the course name or code always sits beside it.
 *
 * @param props The course id that picks the colour.
 * @returns The dot.
 */
export function CourseDot({ courseId }: { courseId: number }) {
  return <span className="kh-course-dot" data-course-tone={courseTone(courseId)} aria-hidden />;
}
