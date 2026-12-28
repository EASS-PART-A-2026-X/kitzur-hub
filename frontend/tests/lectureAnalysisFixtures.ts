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
    analyzed: false,
    summary: null,
    radar_hits: [],
    tasks: [],
    active_job_id: null,
  };
}

/** Lecture 5 after an analysis: a two-section summary, two radar hits and three cards. */
export const ANALYSIS: LectureAnalysis = {
  lecture_id: 5,
  analyzed: true,
  summary: {
    overview: "השיעור מסביר את שיטות HTTP ואת קודי הסטטוס.",
    sections: [
      {
        title: "קודי סטטוס",
        what: "כל תשובת HTTP מגיעה עם קוד שמספר אם הבקשה הצליחה.",
        why: "לפי הקוד הלקוח יודע אם לנסות שוב או לתקן את הבקשה.",
        how: ["2xx הצלחה", "4xx שגיאת לקוח"],
        example: {
          problem: "שולחים בקשה עם שדה חסר.",
          solution: "השרת מחזיר 422.",
          takeaway: "4xx אומר שהבעיה בבקשה.",
        },
        flow: null,
        segment_index: 0,
        start_sec: 0,
      },
      {
        title: "PATCH מול PUT",
        what: "PATCH מעדכן חלק מהשדות ו-PUT מחליף את כל המשאב.",
        why: "שאלה קבועה במבחן.",
        how: ["PATCH שולח רק את מה שהשתנה"],
        example: null,
        flow: { label: "עדכון משאב", steps: ["קריאה", "שינוי", "שליחה"] },
        segment_index: 2,
        start_sec: 71,
      },
    ],
    glossary: [{ term: "Idempotent", definition: "בקשה שאפשר לשלוח שוב בלי לשנות את התוצאה." }],
    admin: [],
    class_qa: [],
    lecturer_notes: [],
    self_check: [],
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
