/**
 * MSW helpers for mock exam hub and attempt routes.
 */
import { HttpResponse, http } from "msw";
import type {
  GenerateMockExamJob,
  GradingProblem,
  MockExamAttemptDetail,
  MockExamAttemptSummary,
  MockExamRubricBody,
  MockExamSubmitBody,
  MockExamSummary,
} from "../../src/api/types";
import { TEMPLATE } from "../examFixtures";
import {
  generateJob,
  inProgressAttempt,
  MOCK_EXAM_PUBLIC,
  SAVED_PRACTICE_QUESTION,
  submittedAttempt,
} from "../mockExamFixtures";
import { serveExams } from "./exams";
import { serveFrame } from "./frame";
import { apiUrl, server } from "./server";

/** Calls captured by the mock exam hub handlers. */
export interface MockHubCalls {
  generates: number;
  starts: number[];
  deletes: number[];
  examReads: number;
  attemptReads: number[];
}

/**
 * Serve course 1 with a confirmed template, mock exams, attempts and generation jobs.
 *
 * @param exams Mutable list of mock exams.
 * @param jobs Mutable list of generation jobs, newest first.
 * @param attemptsByExam Past attempt summaries per exam id.
 * @returns Recorded calls.
 */
export function serveMockExamHub(
  exams: MockExamSummary[],
  jobs: GenerateMockExamJob[] = [],
  attemptsByExam: Record<number, MockExamAttemptSummary[]> = {},
): MockHubCalls {
  const calls: MockHubCalls = {
    generates: 0,
    starts: [],
    deletes: [],
    examReads: 0,
    attemptReads: [],
  };
  serveExams({ template: TEMPLATE, past_exam_count: 1 }, jobs, exams);
  server.use(
    http.get(apiUrl("/courses/1/mock-exams"), () => {
      calls.examReads += 1;
      return HttpResponse.json(exams);
    }),
    http.get(apiUrl("/mock-exams/:examId"), ({ params }) => {
      const examId = Number(params.examId);
      const summary = exams.find((item) => item.id === examId);
      return HttpResponse.json({
        ...MOCK_EXAM_PUBLIC,
        id: examId,
        title: summary?.title ?? MOCK_EXAM_PUBLIC.title,
      });
    }),
    http.post(apiUrl("/courses/1/mock-exams/generate"), () => {
      calls.generates += 1;
      const job = generateJob();
      jobs.unshift(job);
      return HttpResponse.json(job, { status: 202 });
    }),
    http.post(apiUrl("/mock-exams/:examId/attempts"), ({ params }) => {
      const examId = Number(params.examId);
      calls.starts.push(examId);
      return HttpResponse.json(inProgressAttempt({ id: 99, mock_exam_id: examId }), {
        status: 201,
      });
    }),
    http.get(apiUrl("/mock-exams/:examId/attempts"), ({ params }) => {
      const examId = Number(params.examId);
      calls.attemptReads.push(examId);
      return HttpResponse.json(attemptsByExam[examId] ?? []);
    }),
    http.delete(apiUrl("/mock-exams/:examId"), ({ params }) => {
      const examId = Number(params.examId);
      calls.deletes.push(examId);
      const index = exams.findIndex((exam) => exam.id === examId);
      if (index >= 0) exams.splice(index, 1);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return calls;
}

/** Calls captured by the attempt handlers. */
export interface AttemptCalls {
  submits: MockExamSubmitBody[];
  checks: MockExamSubmitBody[];
  rubrics: MockExamRubricBody[];
  savedParts: Array<{ examId: number; questionId: number; partId: string }>;
}

/**
 * Serve one mock exam attempt with submit, rubric grading and save-to-practice.
 *
 * @param current Starting attempt detail; replaced on submit or rubric tick.
 * @param onSubmit Optional custom submit handler (for example to return 422).
 * @param onRubric Optional custom rubric updater returning the updated attempt.
 * @param onCheck The unreadable answers a check finds; none by default.
 * @returns Recorded calls.
 */
export function serveMockExamAttempt(
  current: MockExamAttemptDetail,
  onSubmit?: (body: MockExamSubmitBody) => Response | Promise<Response>,
  onRubric?: (body: MockExamRubricBody, prev: MockExamAttemptDetail) => MockExamAttemptDetail,
  onCheck: (body: MockExamSubmitBody) => GradingProblem[] = () => [],
): AttemptCalls {
  const calls: AttemptCalls = { submits: [], checks: [], rubrics: [], savedParts: [] };
  let state = current;
  serveFrame();
  server.use(
    http.get(apiUrl(`/mock-exam-attempts/${current.id}`), () => HttpResponse.json(state)),
    http.get(apiUrl("/courses/1/mock-exams"), () => HttpResponse.json([])),
    http.get(apiUrl("/courses/1/practice/summary"), () =>
      HttpResponse.json({
        questions: 1,
        attempted_questions: 0,
        attempts: 0,
        correct_attempts: 0,
        accuracy: null,
      }),
    ),
    http.post(apiUrl(`/mock-exam-attempts/${current.id}/submit`), async ({ request }) => {
      const body = (await request.json()) as MockExamSubmitBody;
      calls.submits.push(body);
      if (onSubmit) return onSubmit(body);
      state = submittedAttempt({ id: current.id, mock_exam_id: current.mock_exam_id });
      return HttpResponse.json(state);
    }),
    http.post(apiUrl(`/mock-exam-attempts/${current.id}/check`), async ({ request }) => {
      const body = (await request.json()) as MockExamSubmitBody;
      calls.checks.push(body);
      return HttpResponse.json(onCheck(body));
    }),
    http.patch(apiUrl(`/mock-exam-attempts/${current.id}/rubric`), async ({ request }) => {
      const body = (await request.json()) as MockExamRubricBody;
      calls.rubrics.push(body);
      if (onRubric) state = onRubric(body, state);
      return HttpResponse.json(state);
    }),
    http.post(
      apiUrl("/mock-exams/:examId/questions/:questionId/parts/:partId/save-to-practice"),
      ({ params }) => {
        calls.savedParts.push({
          examId: Number(params.examId),
          questionId: Number(params.questionId),
          partId: String(params.partId),
        });
        return HttpResponse.json(SAVED_PRACTICE_QUESTION, { status: 201 });
      },
    ),
  );
  return calls;
}
