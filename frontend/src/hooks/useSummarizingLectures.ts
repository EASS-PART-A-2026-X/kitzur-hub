/**
 * Follows the summary jobs of a whole course for the lecture list, which shows many lectures and
 * so cannot follow each one the way the lecture page does.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api, request } from "../api/client";
import { JOB_KIND, JOB_STATUS } from "../api/generated";
import { queryKeys } from "../api/keys";
import type { AnalyzeLectureJob, Lecture } from "../api/types";
import { ACTIVE_JOB_STATUSES, HTTP_METHOD, LIST_PAGE_SIZE } from "../config/constants";
import { SUMMARY_JOBS_POLL_MS } from "../config/lectures";
import { isJobOfLecture } from "../lib/lectureJobs";
import { isAnalyzeLectureJob } from "./useLectureAnalysis";

/**
 * Whether a job is still waiting or running.
 *
 * @param job The job.
 * @returns True until it finished or failed.
 */
function isActive(job: AnalyzeLectureJob): boolean {
  return ACTIVE_JOB_STATUSES.includes(job.status);
}

/**
 * Tell which lectures are being summarized now, and refetch the course once one is finished.
 *
 * Developer note: a job may also finish between leaving the lecture page and opening the list,
 * so a done job whose lecture still says "not summarized" refetches too, once per job.
 *
 * @param courseId The course.
 * @param lectures Its lectures, once loaded.
 * @returns The ids of the lectures being summarized.
 */
export function useSummarizingLectures(
  courseId: number,
  lectures: readonly Lecture[] | undefined,
): ReadonlySet<number> {
  const client = useQueryClient();
  const jobs = useQuery({
    queryKey: queryKeys.jobs.analyzeCourseLectures(courseId),
    queryFn: async (): Promise<AnalyzeLectureJob[]> => {
      const list = await request(HTTP_METHOD.GET, () =>
        api.GET("/jobs", {
          params: {
            query: {
              course_id: courseId,
              kind: JOB_KIND.ANALYZE_LECTURE,
              limit: LIST_PAGE_SIZE,
            },
          },
        }),
      );
      return list.filter(isAnalyzeLectureJob);
    },
    // A job started a moment ago on the lecture page must show, whatever was cached before.
    staleTime: 0,
    refetchInterval: ({ state }) => (state.data?.some(isActive) ? SUMMARY_JOBS_POLL_MS : false),
  });

  const seen = useRef<{ watched: Set<number>; refreshed: Set<number> }>({
    watched: new Set(),
    refreshed: new Set(),
  });
  useEffect(() => {
    const { watched, refreshed } = seen.current;
    let changed = false;
    for (const job of jobs.data ?? []) {
      if (isActive(job)) {
        watched.add(job.id);
        continue;
      }
      if (job.status !== JOB_STATUS.DONE || refreshed.has(job.id)) continue;
      const outdated = lectures?.some((item) => !item.analyzed && isJobOfLecture(job, item));
      if (!watched.has(job.id) && !outdated) continue;
      refreshed.add(job.id);
      changed = true;
    }
    if (!changed) return;
    for (const queryKey of [
      queryKeys.lectures.all,
      queryKeys.tasks.byCourse(courseId),
      queryKeys.courses.all,
    ])
      void client.invalidateQueries({ queryKey });
  }, [jobs.data, lectures, courseId, client]);

  const active = (jobs.data ?? []).filter(isActive);
  return new Set(
    (lectures ?? [])
      .filter((lecture) => active.some((job) => isJobOfLecture(job, lecture)))
      .map((lecture) => lecture.id),
  );
}
