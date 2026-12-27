/**
 * On-demand practice generation: start a `generate_practice` job and follow the course's newest
 * one across tab changes, reloads and 409 conflicts.
 */
import { useEffect, useState } from "react";
import { api, request } from "../api/client";
import { JOB_KIND, JOB_STATUS } from "../api/generated";
import { queryKeys } from "../api/keys";
import type { GeneratePracticeJob, Job } from "../api/types";
import { HTTP_METHOD } from "../config/constants";
import { isJobOfLecture } from "../lib/lectureJobs";
import { useBusyStart } from "./useBusyStart";
import { useCourseJob } from "./useCourseJob";
import { useLectures } from "./useLectures";

/** What the student asked to generate. */
export interface GeneratePracticeRequest {
  lecture_id: number;
  count: number;
}

/** Where a generation is followed from. */
interface GeneratePracticeOptions {
  courseId: number;
  /** Show only this lecture's generation as running or failed; null shows any of the course. */
  lectureId: number | null;
  /** Called when a generation the student waited for here is done, to open its questions. */
  onGenerated: (job: GeneratePracticeJob) => void;
}

/** What a screen needs to start a generation and say how the start went. */
export interface PracticeGeneration {
  starting: boolean;
  failed: boolean;
  busy: boolean;
  /** The lecture of the newest generation shown here, if any. */
  lectureId: number | null;
  generate: (body: GeneratePracticeRequest) => void;
}

/**
 * Whether a job is a practice generation.
 *
 * @param job Any job.
 * @returns True for generate_practice jobs, narrowing the type.
 */
function isGeneratePracticeJob(job: Job): job is GeneratePracticeJob {
  return job.kind === JOB_KIND.GENERATE_PRACTICE;
}

/**
 * Start practice generation for a course and follow its newest generation.
 *
 * Developer note: the backend runs one generation per course, so the course's newest job is
 * followed and `lectureId` only decides whether it is shown here. `waiting` keeps a generation
 * from replacing a round the student is answering: it holds from the first read of the job list
 * (a running job found then is reconnected to) and from every start, and ends once there is
 * nothing to wait for. A job that shows up later, from another window, stays in the background
 * and its questions come with the next round. Deleting a lecture ends its generation as failed;
 * that is not a failure to retry, so one that names a lecture no longer in the course is not shown.
 *
 * @param options The course, the lecture filter and the handler for finished questions.
 * @returns Whether the job list was read, whether to show progress, the live progress, the
 *   failure, starting and conflict flags, and the start function.
 */
export function useGeneratePractice({ courseId, lectureId, onGenerated }: GeneratePracticeOptions) {
  const lectures = useLectures(courseId);
  const [waiting, setWaiting] = useState(true);
  /** Whether a generation belongs to what this page shows. @param job The generation. */
  const isShown = (job: GeneratePracticeJob) =>
    lectureId === null || job.input.lecture_id === lectureId;
  /** Whether the lecture a generation names was deleted. @param job The generation. */
  const lostLecture = (job: GeneratePracticeJob) =>
    job.input.lecture_id != null &&
    lectures.data !== undefined &&
    !lectures.data.some((lecture) => isJobOfLecture(job, lecture));

  const { latest, loaded, progress, start, conflictSettled } = useCourseJob({
    courseId,
    kind: JOB_KIND.GENERATE_PRACTICE,
    jobsKey: queryKeys.jobs.generatePractice(courseId),
    isKind: isGeneratePracticeJob,
    startJob: (body: GeneratePracticeRequest): Promise<Job> =>
      request(HTTP_METHOD.POST, () =>
        api.POST("/courses/{course_id}/practice/generate", {
          params: { path: { course_id: courseId } },
          body,
        }),
      ),
    doneKey: queryKeys.practice.all,
    onDone: (job) => {
      if (waiting && isShown(job)) onGenerated(job);
    },
  });
  const { busy, run } = useBusyStart(start, progress !== null, conflictSettled);
  const shown = latest !== null && isShown(latest) ? latest : null;
  const active = shown !== null && progress !== null;
  const starting = start.isPending;

  useEffect(() => {
    if (loaded && !active && !starting) setWaiting(false);
  }, [loaded, active, starting]);

  return {
    loaded,
    running: active && waiting,
    progress,
    failed: shown?.status === JOB_STATUS.FAILED && !starting && !lostLecture(shown),
    starting,
    busy,
    lectureId: shown?.input.lecture_id ?? null,
    /** Start a generation and wait for it here. @param body What to generate. */
    generate: (body: GeneratePracticeRequest) => {
      setWaiting(true);
      run(body);
    },
  };
}
