/**
 * Handlers for what the course frame loads on every course route.
 */
import { HttpResponse, http } from "msw";
import { AIMODE, JOB_KIND } from "../../src/api/generated";
import type {
  AIModeStatus,
  AIModeUpdate,
  CalendarItem,
  Course,
  Lecture,
  Task,
} from "../../src/api/types";
import { COURSE } from "../fixtures";
import { emptyAnalysis } from "../lectureAnalysisFixtures";
import { apiUrl, server } from "./server";

/** The default AI mode: offline demo, with an OpenRouter key so live mode can be switched on. */
export const OFFLINE_WITH_KEY: AIModeStatus = {
  mode: AIMODE.OFFLINE,
  can_go_live: true,
  active_model: "test",
  live_model: "openrouter:demo",
};

/** Job kinds the course pages follow on load, served as an empty list. */
const FRAME_JOB_KINDS: (string | null)[] = [JOB_KIND.ANALYZE_LECTURE, JOB_KIND.GENERATE_PRACTICE];

/**
 * Serve the course list, each course, each course's lectures and tasks, an empty exam
 * template state (the Desk reads it for its next step), an empty exam radar, no materials and
 * no mock exams (the Desk's stat cards), and for every
 * lecture an empty analysis with no analyze or practice jobs (the lecture and practice pages
 * follow them), the given
 * calendar items (the course rail and the Control Center), and the AI mode of the side column
 * footer (offline, with a key so live mode can be switched on; a PUT switches it).
 *
 * Tests that need a mutable list register their own handler afterwards,
 * which takes precedence over this one.
 *
 * @param options Courses to serve, the lectures and tasks every course returns, the calendar
 *   items and the AI mode status.
 */
export function serveFrame({
  courses = [COURSE],
  lectures = [],
  tasks = [],
  calendar = [],
  aiMode = OFFLINE_WITH_KEY,
}: {
  courses?: Course[];
  lectures?: Lecture[];
  tasks?: Task[];
  calendar?: CalendarItem[];
  aiMode?: AIModeStatus;
} = {}) {
  let mode = aiMode;
  server.use(
    http.get(apiUrl("/calendar"), () => HttpResponse.json(calendar)),
    http.get(apiUrl("/ai/mode"), () => HttpResponse.json(mode)),
    http.put(apiUrl("/ai/mode"), async ({ request }) => {
      const body = (await request.json()) as AIModeUpdate;
      mode = { ...mode, mode: body.mode };
      return HttpResponse.json(mode);
    }),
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
      http.get(apiUrl(`/courses/${course.id}/materials`), () => HttpResponse.json([])),
      http.get(apiUrl(`/courses/${course.id}/mock-exams`), () => HttpResponse.json([])),
      http.get(apiUrl(`/courses/${course.id}/practice/summary`), () =>
        HttpResponse.json({
          questions: 0,
          attempted_questions: 0,
          attempts: 0,
          correct_attempts: 0,
          accuracy: null,
        }),
      ),
    ]),
    http.get(apiUrl("/courses/:courseId/practice/counts"), () =>
      HttpResponse.json(
        lectures.map(({ id }) => ({
          lecture_id: id,
          questions: 1,
          answer_types: { choice: 1, final: 1, rubric: 1 },
        })),
      ),
    ),
    http.get(apiUrl("/lectures/:lectureId/analysis"), ({ params }) =>
      HttpResponse.json(emptyAnalysis(Number(params.lectureId))),
    ),
    // Other job kinds fall through to the test's own `/jobs` handler.
    http.get(apiUrl("/jobs"), ({ request }) =>
      FRAME_JOB_KINDS.includes(new URL(request.url).searchParams.get("kind"))
        ? HttpResponse.json([])
        : undefined,
    ),
  );
}
