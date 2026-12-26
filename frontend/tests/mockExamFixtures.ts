/**
 * Shared fixtures for mock exam hub, runner and results tests.
 */
import type {
  GenerateMockExamJob,
  MockExamAttemptDetail,
  MockExamAttemptSummary,
  MockExamPublic,
  MockExamQuestion,
  MockExamSummary,
  PracticeQuestion,
} from "../src/api/types";

export const MOCK_EXAM_SUMMARY: MockExamSummary = {
  id: 50,
  course_id: 1,
  title: "מבחן לדוגמה #1",
  duration_minutes: 90,
  total_points: 105,
  cap_points: 100,
  question_count: 2,
  warning_count: 0,
  attempt_count: 0,
  best_capped_points: null,
  active_attempt_id: null,
  created_at: "2026-12-15T10:00:00Z",
};

export const PARTIAL_EXAM_SUMMARY: MockExamSummary = {
  ...MOCK_EXAM_SUMMARY,
  id: 51,
  title: "Algorithms Mock #2",
  warning_count: 2,
  attempt_count: 2,
  best_capped_points: 88,
  active_attempt_id: 91,
};

const SHARED_TABLE = {
  kind: "table" as const,
  id: "s1",
  title: "טבלת פריטים",
  headers: ["פריט", "משקל", "ערך"],
  rows: [
    ["A", "2", "6"],
    ["B", "3", "9"],
  ],
  caption: "W = 5",
};

export const EXAM_Q1: MockExamQuestion = {
  id: 101,
  position: 1,
  template_question_id: "q1",
  prompt: "חשבו את הערך המרבי בבעיית התרמיל.",
  topic: "תכנון דינמי",
  choice_mode: "mandatory",
  choose_k: null,
  shared_stimulus_from_id: null,
  shared_stimulus_from_position: null,
  points: 50,
  stimuli: [SHARED_TABLE],
  shared_stimuli: [],
  parts: [
    {
      id: "p1",
      label: "א",
      prompt: "מה הערך המרבי?",
      points: 30,
      answer_type: "final",
      final_format: "number",
      grounding: { lecture_id: 10, segment_index: 7, timestamp: "04:15", quote: "טבלת תרמיל" },
    },
    {
      id: "p2",
      label: "ב",
      prompt: "מה הסיבוכיות?",
      points: 20,
      answer_type: "choice",
      options: ["O(n)", "O(nW)"],
    },
  ],
};

export const EXAM_Q2: MockExamQuestion = {
  id: 102,
  position: 2,
  template_question_id: "q2",
  prompt: "ענו על שניים משלושת הסעיפים הבאים.",
  topic: "Dynamic Programming Proofs",
  choice_mode: "choose_k",
  choose_k: 2,
  shared_stimulus_from_id: 101,
  shared_stimulus_from_position: 1,
  points: 55,
  stimuli: [],
  shared_stimuli: [SHARED_TABLE],
  parts: [
    {
      id: "q2a",
      label: "א",
      prompt: "כתבו את סדרת הפריטים.",
      points: 25,
      answer_type: "final",
      final_format: "sequence",
      grounding: { lecture_id: 10, segment_index: 12, timestamp: "08:30", quote: "שחזור פריטים" },
    },
    {
      id: "q2b",
      label: "ב",
      prompt: "האם האלגוריתם החמדן תמיד אופטימלי?",
      points: 30,
      answer_type: "choice",
      options: ["כן", "לא"],
    },
    {
      id: "q2c",
      label: "ג",
      prompt: "הוכיחו נכונות נוסחת הנסיגה.",
      points: 25,
      answer_type: "rubric",
    },
  ],
};

export const MOCK_EXAM_PUBLIC: MockExamPublic = {
  id: 50,
  course_id: 1,
  template_id: 10,
  title: "מבחן לדוגמה #1",
  duration_minutes: 90,
  total_points: 105,
  cap_points: 100,
  rules: ["חומר פתוח", "Allowed: basic calculator"],
  warnings: [],
  created_at: "2026-12-15T10:00:00Z",
  questions: [EXAM_Q1, EXAM_Q2],
};

/**
 * Build a generate_mock_exam job.
 *
 * @param overrides Fields to override.
 * @returns The job.
 */
export function generateJob(overrides: Partial<GenerateMockExamJob> = {}): GenerateMockExamJob {
  return {
    id: 31,
    kind: "generate_mock_exam",
    status: "queued",
    course_id: 1,
    attempt: 0,
    input: {},
    result: null,
    error: null,
    created_at: "2026-12-15T10:00:00Z",
    finished_at: null,
    ...overrides,
  };
}

/**
 * Build an in-progress attempt detail.
 *
 * @param overrides Fields to override.
 * @returns The in-progress attempt.
 */
export function inProgressAttempt(
  overrides: Partial<MockExamAttemptDetail> = {},
): MockExamAttemptDetail {
  return {
    id: 90,
    mock_exam_id: 50,
    status: "in_progress",
    started_at: "2026-12-15T12:00:00Z",
    submitted_at: null,
    earned_points: null,
    capped_points: null,
    max_points: 100,
    fully_graded: false,
    exam: MOCK_EXAM_PUBLIC,
    answers: {},
    question_results: [],
    topic_scores: [],
    ...overrides,
  };
}

/**
 * Build a submitted attempt detail with one ungraded rubric part by default.
 *
 * @param overrides Fields to override.
 * @returns The submitted attempt.
 */
export function submittedAttempt(
  overrides: Partial<MockExamAttemptDetail> = {},
): MockExamAttemptDetail {
  return {
    id: 90,
    mock_exam_id: 50,
    status: "submitted",
    started_at: "2026-12-15T12:00:00Z",
    submitted_at: "2026-12-15T12:42:15Z",
    earned_points: 80,
    capped_points: 80,
    max_points: 100,
    fully_graded: false,
    exam: MOCK_EXAM_PUBLIC,
    answers: {
      101: [
        { answer_type: "final", part_id: "p1", value: "15" },
        { answer_type: "choice", part_id: "p2", chosen_index: 1 },
      ],
      102: [{ answer_type: "choice", part_id: "q2b", chosen_index: 1 }],
    },
    question_results: [
      {
        question_id: 101,
        position: 1,
        topic: "תכנון דינמי",
        correct: true,
        earned_points: 50,
        max_points: 50,
        part_results: [
          {
            part_id: "p1",
            answer_type: "final",
            answered: true,
            counted: true,
            correct: true,
            earned: 30,
            points: 30,
            final_key: { format: "number", value: 15, tolerance: 0 },
            explanation: "בוחרים את שני הפריטים.",
          },
          {
            part_id: "p2",
            answer_type: "choice",
            answered: true,
            counted: true,
            correct: true,
            earned: 20,
            points: 20,
            correct_index: 1,
          },
        ],
      },
      {
        question_id: 102,
        position: 2,
        topic: "Dynamic Programming Proofs",
        correct: false,
        earned_points: 30,
        max_points: 55,
        part_results: [
          {
            part_id: "q2a",
            answer_type: "final",
            answered: false,
            counted: false,
            correct: false,
            earned: 0,
            points: 25,
            final_key: {
              format: "sequence",
              items: ["A", "B"],
              ordered: false,
              case_sensitive: false,
            },
          },
          {
            part_id: "q2b",
            answer_type: "choice",
            answered: true,
            counted: true,
            correct: true,
            earned: 30,
            points: 30,
            correct_index: 1,
          },
          {
            part_id: "q2c",
            answer_type: "rubric",
            answered: false,
            counted: true,
            correct: false,
            earned: 0,
            points: 25,
            model_solution: "אינדוקציה על מספר הפריטים.",
            rubric: [
              { id: "r1", text: "הגדרת תת-בעיה מדויקת", points: 15 },
              { id: "r2", text: "הוכחת צעד האינדוקציה", points: 10 },
            ],
            ticked: [],
          },
        ],
      },
    ],
    topic_scores: [
      { topic: "תכנון דינמי", earned_points: 50, max_points: 50 },
      { topic: "Dynamic Programming Proofs", earned_points: 30, max_points: 55 },
    ],
    ...overrides,
  };
}

export const SUBMITTED_ATTEMPT_SUMMARY: MockExamAttemptSummary = {
  id: 90,
  mock_exam_id: 51,
  status: "submitted",
  started_at: "2026-12-15T10:30:00Z",
  submitted_at: "2026-12-15T11:15:00Z",
  earned_points: 88,
  capped_points: 88,
  max_points: 100,
  fully_graded: true,
};

export const SAVED_PRACTICE_QUESTION: PracticeQuestion = {
  id: 700,
  course_id: 1,
  lecture_id: 10,
  source: "mock_exam",
  prompt: EXAM_Q1.prompt,
  choice_mode: "mandatory",
  choose_k: null,
  points: 30,
  attempt_count: 0,
  stimuli: [SHARED_TABLE],
  parts: [EXAM_Q1.parts[0]],
};
