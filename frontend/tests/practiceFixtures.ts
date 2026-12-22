/**
 * Practice questions in the v2 shape: a one-part choice, a one-part rubric, and a rich
 * question with every stimulus kind, sub-parts and every answer type.
 */
import type { AttemptResult, GeneratePracticeJob, PracticeQuestion } from "../src/api/types";

const BASE: Omit<PracticeQuestion, "id" | "prompt" | "points" | "parts"> = {
  course_id: 1,
  lecture_id: 5,
  source: "manual",
  topic: null,
  choose_k: null,
  choice_mode: "mandatory",
  shared_stimulus_from_id: null,
  attempt_count: 0,
  stimuli: [],
};

export const CHOICE_Q: PracticeQuestion = {
  ...BASE,
  id: 21,
  prompt: "איזה קוד מחזירה מחיקה מוצלחת?",
  points: 1,
  parts: [
    {
      id: "1",
      label: "א",
      points: 1,
      answer_type: "choice",
      options: ["200", "201", "204", "404"],
    },
  ],
};

export const RUBRIC_Q: PracticeQuestion = {
  ...BASE,
  id: 22,
  prompt: "מהי תבנית PARD?",
  points: 1,
  parts: [
    {
      id: "1",
      label: "א",
      points: 1,
      answer_type: "rubric",
    },
  ],
};

export const NUMBER_Q: PracticeQuestion = {
  ...BASE,
  id: 23,
  prompt: "תרמילאי עם W = 7.",
  points: 2,
  parts: [
    { id: "1", label: "א", points: 1, answer_type: "final", final_format: "number" },
    { id: "2", label: "ב", points: 1, answer_type: "final", final_format: "number" },
  ],
};

export const RICH_Q: PracticeQuestion = {
  ...BASE,
  id: 30,
  lecture_id: null,
  topic: "עץ פורש מינימלי",
  prompt: "גרף עם משקל משתנה X.",
  points: 20,
  choose_k: 2,
  choice_mode: "choose_k",
  stimuli: [
    { kind: "text", id: "story", title: "התרחיש", body: "רשת של ארבע ערים." },
    {
      kind: "table",
      id: "items",
      title: "הפריטים",
      headers: ["פריט", "משקל"],
      rows: [
        ["1", "3"],
        ["2", "4"],
      ],
      caption: "W = 7",
    },
    {
      kind: "graph",
      id: "g",
      title: "הגרף G",
      directed: true,
      nodes: [
        { id: "A", label: "A", x: 10, y: 10 },
        { id: "B", label: "B" },
        { id: "C", label: "C" },
      ],
      edges: [
        { source: "A", target: "B", weight: "X" },
        { source: "B", target: "C", weight: "4" },
      ],
    },
    { kind: "string", id: "p", title: "המחרוזת P", value: "abab", label: "P", indexed: true },
    { kind: "math", id: "m", title: "נוסחה", latex: "\\frac{a}{b}", display: true },
  ],
  parts: [
    {
      id: "a",
      label: "א",
      prompt: "מה הסיבוכיות?",
      points: 10,
      answer_type: "choice",
      options: ["O(n)", "O(nW)"],
    },
    {
      id: "b",
      label: "ב",
      points: 10,
      sub_parts: [
        {
          id: "b1",
          label: "1",
          prompt: "צלעות העץ",
          points: 6,
          answer_type: "final",
          final_format: "edge_list",
        },
        {
          id: "b2",
          label: "2",
          prompt: "הוכיחו",
          points: 4,
          answer_type: "rubric",
        },
      ],
    },
    { id: "c", label: "ג", points: 10, answer_type: "final", final_format: "number" },
  ],
};

export const RICH_RESULT: AttemptResult = {
  id: 9,
  question_id: 30,
  correct: false,
  earned_points: 13,
  max_points: 20,
  part_results: [
    {
      part_id: "a",
      answer_type: "choice",
      answered: true,
      counted: true,
      correct: true,
      earned: 10,
      points: 10,
      correct_index: 1,
      explanation: "טבלה בגודל n על W.",
    },
    {
      part_id: "b1",
      answer_type: "final",
      answered: true,
      counted: true,
      correct: false,
      earned: 0,
      points: 6,
      final_key: {
        format: "edge_list",
        edges: [
          ["A", "B"],
          ["B", "C"],
        ],
        ordered: false,
        directed: false,
      },
    },
    {
      part_id: "b2",
      answer_type: "rubric",
      answered: true,
      counted: true,
      correct: true,
      earned: 3,
      points: 4,
      model_solution: "לפי תכונת החתך.",
      rubric: [
        { id: "cut", text: "חתך מתאים", points: 1 },
        { id: "light", text: "הצלע הקלה ביותר", points: 3 },
      ],
      ticked: ["light"],
    },
    {
      part_id: "c",
      answer_type: "final",
      answered: false,
      counted: false,
      correct: false,
      earned: 0,
      points: 10,
      final_key: { format: "number", value: 7, tolerance: 0 },
    },
  ],
};

/** The rich question just submitted: its rubric part is shown but not yet ticked. */
export const RICH_SUBMITTED: AttemptResult = {
  ...RICH_RESULT,
  correct: false,
  earned_points: 10,
  part_results: RICH_RESULT.part_results.map((part) =>
    part.part_id === "b2"
      ? { ...part, answered: false, correct: false, earned: 0, ticked: [] }
      : part,
  ),
};

/**
 * A practice generation job for lecture 5 of course 1.
 *
 * @param overrides Fields to change.
 * @returns The job, running unless changed.
 */
export function practiceJob(overrides: Partial<GeneratePracticeJob> = {}): GeneratePracticeJob {
  return {
    id: 77,
    kind: "generate_practice",
    status: "running",
    course_id: 1,
    attempt: 1,
    input: { lecture_id: 5, answer_types: ["choice"], count: 5 },
    result: null,
    error: null,
    created_at: "2026-12-16T10:00:00Z",
    finished_at: null,
    ...overrides,
  };
}
