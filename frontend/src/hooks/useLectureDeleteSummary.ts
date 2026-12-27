/**
 * Load the counts of everything made from a lecture before confirming its permanent deletion.
 */
import { useQuery } from "@tanstack/react-query";
import { lectureAnalysisQuery, lecturePracticeSummaryQuery } from "../api/queries";
import type { Lecture } from "../api/types";

/** Counts of what a lecture's deletion takes, or undefined when not yet known or unavailable. */
export interface LectureDeleteCounts {
  transcript: number;
  summary: number | undefined;
  hints: number | undefined;
  questions: number | undefined;
}

/** What is lost with a lecture, and how many tasks found in it stay behind. */
interface LectureDeleteSummary {
  counts: LectureDeleteCounts;
  keptTasks: number;
}

/**
 * Query what a lecture holds. Called by the dialog, so nothing loads until it opens.
 *
 * @param lecture Lecture about to be deleted.
 * @returns Real counts where available.
 */
export function useLectureDeleteSummary(
  lecture: Pick<Lecture, "id" | "course_id" | "segment_count">,
): LectureDeleteSummary {
  const analysis = useQuery(lectureAnalysisQuery(lecture.id)).data;
  const practice = useQuery(lecturePracticeSummaryQuery(lecture.course_id, lecture.id)).data;
  return {
    counts: {
      transcript: lecture.segment_count,
      summary: analysis && Number(analysis.summary !== null),
      hints: analysis?.radar_hits.length,
      questions: practice?.questions,
    },
    keptTasks: analysis?.tasks?.length ?? 0,
  };
}
