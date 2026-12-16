/**
 * Lecture analysis payloads for component tests.
 */
import type { AnalyzeLectureJob, LectureAnalysis } from "../src/api/types";

/**
 * The analysis of a lecture that was never analyzed.
 *
 * @param lectureId Lecture id.
 * @returns An empty analysis with no running job.
 */
export function emptyAnalysis(lectureId: number): LectureAnalysis {
  return {
    lecture_id: lectureId,
    summary: null,
    radar_hits: [],
    card_count: 0,
    tasks: [],
    active_job_id: null,
  };
}

/** Lecture 5 after an analysis: a two-section summary, two radar hits and three cards. */
export const ANALYSIS: LectureAnalysis = {
  lecture_id: 5,
  summary: {
    overview: "השיעור מסביר את שיטות HTTP ואת קודי הסטטוס.",
    sections: [
      {
        title: "קודי סטטוס",
        bullets: ["2xx הצלחה", "4xx שגיאת לקוח"],
        segment_index: 0,
        quote: "היום נדבר על HTTP ועל קודי סטטוס.",
        start_sec: 0,
      },
      {
        title: "PATCH מול PUT",
        bullets: ["PATCH מעדכן חלק מהשדות"],
        segment_index: 2,
        quote: "PATCH מעדכן רק את השדות שנשלחו.",
        start_sec: 71,
      },
    ],
    updated_at: "2026-12-15T12:00:00Z",
  },
  radar_hits: [
    {
      id: 1,
      lecture_id: 5,
      segment_index: 2,
      start_sec: 71,
      quote: "PATCH מעדכן רק את השדות שנשלחו.",
      topic: "PATCH לעומת PUT",
      reason: "המרצה אמר שזו שאלה קבועה במבחן",
      signal_kind: "explicit_exam",
      timestamp: "01:11",
    },
    {
      id: 2,
      lecture_id: 5,
      segment_index: 1,
      start_sec: 61,
      quote: "מה ההבדל בין PATCH ל-PUT?",
      topic: "ההבדל בין השיטות",
      reason: "סטודנט שאל והמרצה ענה בהרחבה",
      signal_kind: "student_qa",
      timestamp: "01:01",
    },
  ],
  card_count: 3,
  tasks: [],
  active_job_id: null,
};

/**
 * Build an analyze-lecture job of lecture 5.
 *
 * @param overrides Fields to change.
 * @returns The job.
 */
export function analyzeJob(overrides: Partial<AnalyzeLectureJob> = {}): AnalyzeLectureJob {
  return {
    id: 40,
    kind: "analyze_lecture",
    status: "queued",
    course_id: 1,
    attempt: 0,
    input: { lecture_id: 5 },
    result: null,
    error: null,
    created_at: "2026-12-16T10:00:00Z",
    finished_at: null,
    ...overrides,
  };
}
