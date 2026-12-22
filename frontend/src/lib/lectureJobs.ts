/**
 * Matching background jobs to the lecture they ran for.
 */
import type { AnalyzeLectureJob, GeneratePracticeJob, Lecture } from "../api/types";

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
