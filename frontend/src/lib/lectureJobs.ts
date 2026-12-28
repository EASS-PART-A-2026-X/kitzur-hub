/**
 * Matching background jobs to the lecture they ran for, and checking whether a failure is newer
 * than the saved result.
 */
import { JOB_STATUS } from "../api/generated";
import type { AnalyzeLectureJob, GeneratePracticeJob, JobStatus, Lecture } from "../api/types";

/**
 * Whether a job ran for this lecture. A job older than the lecture is not its own: it ran for a
 * deleted lecture that had the same id.
 *
 * @param job A job that can name a lecture.
 * @param lecture The lecture.
 * @returns True when the job is the lecture's own.
 */
export function isJobOfLecture(
  job: AnalyzeLectureJob | GeneratePracticeJob,
  lecture: Lecture,
): boolean {
  return (
    job.input.lecture_id === lecture.id &&
    Date.parse(job.created_at) >= Date.parse(lecture.created_at)
  );
}

/**
 * Whether the newest background job failed after the resource was last saved, so its failure is
 * still news. An older failure is history the saved output already replaced.
 *
 * @param job The newest job, if any.
 * @param saved The saved output carrying `updated_at`, if any.
 * @returns True when the failure should be shown.
 */
export function failedSinceSave(
  job: { status: JobStatus; created_at: string } | null,
  saved: { updated_at: string } | null,
): boolean {
  if (job?.status !== JOB_STATUS.FAILED) return false;
  return saved === null || Date.parse(job.created_at) > Date.parse(saved.updated_at);
}
