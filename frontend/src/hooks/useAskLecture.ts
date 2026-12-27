/**
 * "Ask the lecture" hooks: past questions and asking. Live progress is `useJobEvents`.
 */
import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { api, request } from "../api/client";
import { queryKeys } from "../api/keys";
import type { AskJob, AskLectureCreate, Job } from "../api/types";
import {
  ACTIVE_JOB_STATUSES,
  ASK_HISTORY_PAGE,
  ASK_JOB_KIND,
  HTTP_METHOD,
} from "../config/constants";
import { clearSentAskDraft } from "./useAskDraft";

/**
 * Whether a job is an ask-the-lecture job.
 *
 * @param job Any job.
 * @returns True for ask_lecture jobs, narrowing the type.
 */
function isAskJob(job: Job): job is AskJob {
  return job.kind === ASK_JOB_KIND;
}

/**
 * Whether a job is still waiting or being worked on.
 *
 * @param job Any job.
 * @returns True for queued and running jobs.
 */
export function isActiveJob(job: AskJob): boolean {
  return ACTIVE_JOB_STATUSES.includes(job.status);
}

/** One loaded page of a history. */
interface AskPage {
  /** The page's questions, newest first. */
  jobs: AskJob[];
  /** Whether older questions exist past this page. */
  more: boolean;
  /** The course's newest question whatever its scope, read with the first page only. */
  latest: AskJob | null;
}

/** A course's or one lecture's questions, as far back as they were loaded. */
interface AskHistory {
  /** The loaded questions, newest first. */
  jobs: AskJob[];
  /** The question being answered now anywhere in the course, or null. */
  active: AskJob | null;
}

/**
 * Read ask_lecture jobs, newest first.
 *
 * @param courseId Course id.
 * @param query Paging, and the lecture to keep to when given.
 * @returns The jobs.
 */
async function fetchAskJobs(
  courseId: number,
  query: { limit: number; offset?: number; lecture_id?: number },
): Promise<AskJob[]> {
  const jobs = await request(HTTP_METHOD.GET, () =>
    api.GET("/jobs", { params: { query: { course_id: courseId, kind: ASK_JOB_KIND, ...query } } }),
  );
  return jobs.filter(isAskJob);
}

/**
 * Read one page of a history.
 *
 * Developer note: the server answers one question per course at a time, so the running one is
 * always the course's newest. A lecture's page reads it in the same step as the lecture's own
 * questions, so a finished answer replaces its progress card at once. One job more than a page is
 * asked for, to know whether older ones exist.
 *
 * @param courseId Course id.
 * @param lectureId The lecture to keep to, or undefined for the whole course.
 * @param offset How many newer questions to skip.
 * @returns The page.
 */
async function fetchAskPage(
  courseId: number,
  lectureId: number | undefined,
  offset: number,
): Promise<AskPage> {
  const scoped = lectureId !== undefined;
  const [jobs, newest] = await Promise.all([
    fetchAskJobs(courseId, { limit: ASK_HISTORY_PAGE + 1, offset, lecture_id: lectureId }),
    scoped && offset === 0 ? fetchAskJobs(courseId, { limit: 1 }) : null,
  ]);
  return {
    jobs: jobs.slice(0, ASK_HISTORY_PAGE),
    more: jobs.length > ASK_HISTORY_PAGE,
    latest: (newest ?? jobs).at(0) ?? null,
  };
}

/**
 * Join the loaded pages into one history.
 *
 * @param data The pages, newest first.
 * @returns The history.
 */
function joinAskPages({ pages }: InfiniteData<AskPage>): AskHistory {
  // A question asked between two page reads shifts the next page by one, so it can repeat a job.
  const byId = new Map(pages.flatMap((page) => page.jobs).map((job) => [job.id, job]));
  const latest = pages.at(0)?.latest ?? null;
  return {
    jobs: [...byId.values()],
    active: latest !== null && isActiveJob(latest) ? latest : null,
  };
}

/**
 * Follow the questions of a course or of one lecture, newest first, a page at a time.
 *
 * @param courseId Course id.
 * @param lectureId The lecture to keep to, or undefined for the whole course.
 * @returns The query for the history; `fetchNextPage` loads older questions.
 */
export function useAskHistory(courseId: number, lectureId?: number) {
  return useInfiniteQuery({
    queryKey: queryKeys.jobs.askHistory(courseId, lectureId),
    queryFn: ({ pageParam }) => fetchAskPage(courseId, lectureId, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.more ? pages.length * ASK_HISTORY_PAGE : undefined),
    select: joinAskPages,
  });
}

/**
 * Ask a question about the course's lectures. The answer arrives as a background job.
 *
 * Developer note: the draft is cleared here and not in a per-call callback, which TanStack
 * skips when the user leaves the page while the question is being sent.
 *
 * @param courseId Course to ask in.
 * @param fixedLectureId The lecture whose Ask tab asks, or undefined for the course page.
 * @returns The mutation; call `mutate({ question, lecture_id })`.
 */
export function useAskLecture(courseId: number, fixedLectureId?: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AskLectureCreate): Promise<Job> =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/courses/{course_id}/ask", { params: { path: { course_id: courseId } }, body }),
      ),
    onSuccess: (_job, { question }) => clearSentAskDraft(courseId, fixedLectureId, question),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.jobs.ask(courseId) }),
  });
}
