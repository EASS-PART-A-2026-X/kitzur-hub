/**
 * Handlers for what the course frame loads on every course route.
 */
import { HttpResponse, http } from "msw";
import type { Course, Lecture } from "../../src/api/types";
import { COURSE } from "../fixtures";
import { apiUrl, server } from "./server";

/**
 * Serve the course list, each course, and each course's lectures.
 *
 * Tests that need a mutable lecture list register their own handler afterwards,
 * which takes precedence over this one.
 *
 * @param options Courses to serve and the lectures every course returns.
 */
export function serveFrame({
  courses = [COURSE],
  lectures = [],
}: {
  courses?: Course[];
  lectures?: Lecture[];
} = {}) {
  server.use(
    http.get(apiUrl("/courses"), () => HttpResponse.json(courses)),
    ...courses.flatMap((course) => [
      http.get(apiUrl(`/courses/${course.id}`), () => HttpResponse.json(course)),
      http.get(apiUrl(`/courses/${course.id}/lectures`), () => HttpResponse.json(lectures)),
    ]),
  );
}
