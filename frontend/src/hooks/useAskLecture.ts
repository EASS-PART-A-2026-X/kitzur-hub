/**
 * "Ask the lecture" hooks: recent questions and asking. Live progress is `useJobEvents`.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, request } from "../api/client";
import { queryKeys } from "../api/keys";
import type { AskJob, AskLectureCreate, Job } from "../api/types";
import {
  ACTIVE_JOB_STATUSES,
  ASK_HISTORY_LIMIT,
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

/**
 * List the course's recent ask_lecture jobs, newest first.
 *
 * @param courseId Course id.
 * @returns The query for the jobs.
 */
export function useAskJobs(courseId: number) {
  return useQuery({
    queryKey: queryKeys.jobs.ask(courseId),
    queryFn: async (): Promise<AskJob[]> => {
      const jobs = await request(HTTP_METHOD.GET, () =>
        api.GET("/jobs", {
          params: {
            query: { course_id: courseId, kind: ASK_JOB_KIND, limit: ASK_HISTORY_LIMIT },
          },
        }),
      );
      return jobs.filter(isAskJob);
    },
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
