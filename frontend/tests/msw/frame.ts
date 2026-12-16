/**
 * Handlers for what the course frame loads on every course route.
 */
import { HttpResponse, http } from "msw";
import type { Course, Lecture, Task } from "../../src/api/types";
import { COURSE } from "../fixtures";
import { apiUrl, server } from "./server";

/**
 * Serve the course list, each course, each course's lectures and tasks, an empty exam
 * template state (the Desk reads it for its next step) and an empty exam radar.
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
      http.get(apiUrl(`/courses/${course.id}/exam-template`), () =>
        HttpResponse.json({ template: null, past_exam_count: 0 }),
      ),
      http.get(apiUrl(`/courses/${course.id}/radar`), () =>
        HttpResponse.json({ hits: [], topic_weights: [] }),
      ),
    ]),
  );
}
