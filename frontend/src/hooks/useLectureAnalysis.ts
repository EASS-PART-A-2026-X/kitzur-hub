/**
 * Lecture analysis hooks: the saved summary, exam radar and card count of one lecture, and its
 * analysis as a background job with live progress.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api, request } from "../api/client";
import { JOB_KIND, JOB_STATUS } from "../api/generated";
import { queryKeys } from "../api/keys";
import type {
  AnalyzeLectureJob,
  Job,
  Lecture,
  LectureAnalysis,
  LectureSummary,
} from "../api/types";
import { HTTP_METHOD, LIST_PAGE_SIZE } from "../config/constants";
import { useBusyStart } from "./useBusyStart";
import { useCourseJob } from "./useCourseJob";

/**
 * Whether a job is a lecture analysis.
 *
 * @param job Any job.
 * @returns True for analyze_lecture jobs, narrowing the type.
 */
function isAnalyzeLectureJob(job: Job): job is AnalyzeLectureJob {
  return job.kind === JOB_KIND.ANALYZE_LECTURE;
}

/**
 * Whether the newest analysis failed after the summary was last saved, so its failure is still
 * news. An older failure is history the saved analysis already replaced.
 *
 * @param job The lecture's newest analysis job, if any.
 * @param summary The saved summary, if any.
 * @returns True when the failure should be shown.
 */
function failedSinceSave(job: AnalyzeLectureJob | null, summary: LectureSummary | null): boolean {
  if (job?.status !== JOB_STATUS.FAILED) return false;
  return summary === null || Date.parse(job.created_at) > Date.parse(summary.updated_at);
}

/**
 * Read one lecture's saved analysis and follow its analysis job across reloads.
 *
 * Developer note: two lectures of one course can be analyzed at the same time, so the course's
 * newest analyze jobs are read (a page of them) and only this lecture's are kept; the newest kept
 * one is this lecture's job. The analysis also names the running job: when it names one the job
 * list does not start with (it was started from another tab after the list loaded), the list is
 * refetched once for that id so the page follows it. A finished job refetches the analysis, the
 * practice cards it wrote and the course radar. A job older than the lecture is not its own: it
 * analyzed a deleted lecture that had the same id.
 *
 * @param lecture The lecture.
 * @returns The analysis query, the newest job, live progress, whether the newest job failed,
 *   the start mutation, the busy flag (409) and the start function.
 */
export function useLectureAnalysis(lecture: Lecture) {
  const { id: lectureId, course_id: courseId } = lecture;
  const importedAt = Date.parse(lecture.created_at);
  const client = useQueryClient();
  const analysis = useQuery({
    queryKey: queryKeys.lectures.analysis(lectureId),
    queryFn: (): Promise<LectureAnalysis> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/lectures/{lecture_id}/analysis", {
          params: { path: { lecture_id: lectureId } },
        }),
      ),
  });
  const jobsKey = queryKeys.jobs.analyzeLecture(courseId, lectureId);
  const job = useCourseJob({
    courseId,
    kind: JOB_KIND.ANALYZE_LECTURE,
    jobsKey,
    isKind: (item): item is AnalyzeLectureJob =>
      isAnalyzeLectureJob(item) &&
      item.input.lecture_id === lectureId &&
      Date.parse(item.created_at) >= importedAt,
    startJob: (): Promise<Job> =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/lectures/{lecture_id}/analyze", {
          params: { path: { lecture_id: lectureId } },
        }),
      ),
    doneKey: queryKeys.lectures.analysis(lectureId),
    alsoDoneKeys: [
      queryKeys.practice.all,
      queryKeys.courses.radar(courseId),
      queryKeys.tasks.byCourse(courseId),
      queryKeys.courses.all,
    ],
    limit: LIST_PAGE_SIZE,
  });

  const activeId = analysis.data?.active_job_id ?? null;
  const latestId = job.latest?.id ?? null;
  const synced = useRef<number | null>(null);
  useEffect(() => {
    if (activeId === null || activeId === latestId || synced.current === activeId) return;
    synced.current = activeId;
    void client.invalidateQueries({ queryKey: jobsKey });
  }, [activeId, latestId, client, jobsKey]);

  const running = job.progress !== null;
  const { busy, run } = useBusyStart(job.start, running, job.conflictSettled);
  const summary = analysis.data?.summary ?? null;

  return {
    analysis,
    latest: job.latest,
    progress: job.progress,
    failed: !running && failedSinceSave(job.latest, summary),
    start: job.start,
    busy,
    run,
  };
}
