/**
 * Handlers for what the course frame loads on every course route.
 */
import { HttpResponse, http } from "msw";
import type { Course, Lecture, Task } from "../../src/api/types";
import { COURSE } from "../fixtures";
import { apiUrl, server } from "./server";

/**
 * Serve the course list, each course, and each course's lectures and tasks.
 *
 * Tests that need a mutable list register their own handler afterwards,
 * which takes precedence over this one.
 *
 * @param options Courses to serve and the lectures and tasks every course returns.
 */
export function serveFrame({
  courses = [COURSE],
  lectures = [],
  tasks = [],
}: {
  courses?: Course[];
  lectures?: Lecture[];
  tasks?: Task[];
} = {}) {
  server.use(
    http.get(apiUrl("/courses"), () => HttpResponse.json(courses)),
    ...courses.flatMap((course) => [
      http.get(apiUrl(`/courses/${course.id}`), () => HttpResponse.json(course)),
      http.get(apiUrl(`/courses/${course.id}/lectures`), () => HttpResponse.json(lectures)),
      http.get(apiUrl(`/courses/${course.id}/tasks`), () => HttpResponse.json(tasks)),
    ]),
  );
}
