/**
 * A mock exam template API with state, for the exams page tests.
 */
import { HttpResponse, http } from "msw";
import type {
  ExamTemplatePut,
  ExamTemplateState,
  ExtractTemplateJob,
  Job,
  MockExamSummary,
} from "../../src/api/types";
import { TEMPLATE } from "../examFixtures";
import { serveFrame } from "./frame";
import { apiUrl, server } from "./server";

/** What the page sent, for assertions. */
export interface ExamCalls {
  puts: ExamTemplatePut[];
  confirms: number;
  deletes: number;
  extracts: number;
  reads: number;
}

/**
 * Build an extract-template job.
 *
 * @param overrides Fields to change.
 * @returns The job.
 */
export function extractJob(overrides: Partial<ExtractTemplateJob> = {}): ExtractTemplateJob {
  return {
    id: 21,
    kind: "extract_template",
    status: "queued",
    course_id: 1,
    attempt: 0,
    input: {},
    result: null,
    error: null,
    created_at: "2026-12-15T10:00:00Z",
    finished_at: null,
    ...overrides,
  };
}

/**
 * Serve course 1 with a template state that the page's writes change.
 *
 * @param state The starting state; mutated by saves, confirms, deletes.
 * @param jobs The course's jobs, newest first; an extraction adds a queued one.
 * @param mockExams The course's generated mock exams.
 * @returns The calls made so far.
 */
export function serveExams(
  state: ExamTemplateState,
  jobs: Job[] = [],
  mockExams: MockExamSummary[] = [],
): ExamCalls {
  const calls: ExamCalls = { puts: [], confirms: 0, deletes: 0, extracts: 0, reads: 0 };
  let version = 0;
  /** A fresh update time, so the page sees every write as a new version. */
  const touch = () => {
    version += 1;
    return `2026-12-15T11:00:${String(version).padStart(2, "0")}Z`;
  };
  const url = apiUrl("/courses/1/exam-template");
  serveFrame();
  server.use(
    http.get(url, () => {
      calls.reads += 1;
      return HttpResponse.json(state);
    }),
    http.put(url, async ({ request }) => {
      const body = (await request.json()) as ExamTemplatePut;
      calls.puts.push(body);
      state.template = {
        ...TEMPLATE,
        spec: body.spec,
        confirmed: body.confirm,
        updated_at: touch(),
      };
      return HttpResponse.json(state.template);
    }),
    http.delete(url, () => {
      calls.deletes += 1;
      state.template = null;
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(`${url}/confirm`, () => {
      calls.confirms += 1;
      if (state.template)
        state.template = { ...state.template, confirmed: true, updated_at: touch() };
      return HttpResponse.json(state.template);
    }),
    http.post(`${url}/extract`, () => {
      calls.extracts += 1;
      const job = extractJob();
      jobs.unshift(job);
      return HttpResponse.json(job, { status: 202 });
    }),
    http.get(apiUrl("/jobs"), ({ request }) => {
      const kind = new URL(request.url).searchParams.get("kind");
      return HttpResponse.json(kind ? jobs.filter((job) => job.kind === kind) : jobs);
    }),
    http.get(apiUrl("/courses/1/mock-exams"), () => HttpResponse.json(mockExams)),
  );
  return calls;
}
