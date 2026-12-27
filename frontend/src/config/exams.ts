/**
 * Constants of the exams section: past exam dates, template limits and editor states.
 * Values marked "mirrors" must change together with the contracts package.
 */

import { FINAL_FORMAT, SOLVER_KIND } from "../api/generated";
import type { FinalFormat, SolverKind } from "../api/types";

/**
 * Exam template and past exam limits. Mirror contracts/kitzur_contracts/limits.py and the
 * MaterialUpdate year bounds; tests/exam-limits.test.ts fails when openapi.json drifts.
 */
export const EXAM_YEAR_MIN = 2000;
export const EXAM_YEAR_MAX = 2100;
export const TEMPLATE_DURATION_MIN = 15;
export const TEMPLATE_DURATION_MAX = 360;
export const TEMPLATE_QUESTIONS_MAX = 12;
export const TEMPLATE_RULES_MAX = 12;
export const TEMPLATE_RULE_MAX = 300;
export const TEMPLATE_PATTERN_MAX = 300;
export const PART_LABEL_MAX = 20;
export const SHORT_ID_MAX = 20;
export const TOPIC_MAX = 80;
export const MAX_PARTS = 12;
export const MAX_SUB_PARTS = 8;
export const PART_POINTS_MAX = 100;
/** Points sums are floats; two sums closer than this are equal. Mirrors POINTS_TOLERANCE. */
export const POINTS_TOLERANCE = 1e-6;
/** "Choose k of n" needs k < n with k >= 1, so at least two parts. */
export const CHOOSE_K_MIN_PARTS = 2;
/** A new template starts as a typical 2-hour exam. */
export const TEMPLATE_DEFAULT_DURATION = 120;
/** A new part starts at a typical sub-question's weight. */
export const TEMPLATE_DEFAULT_PART_POINTS = 10;

/**
 * The final answer format each solver's key comes in. Mirrors SOLVER_FINAL_FORMAT in
 * contracts/kitzur_contracts/templates.py; tests/exam-limits.test.ts fails on drift.
 */
export const SOLVER_FINAL_FORMAT: Record<
  Exclude<SolverKind, typeof SOLVER_KIND.NONE>,
  FinalFormat
> = {
  [SOLVER_KIND.KNAPSACK_01_VALUE]: FINAL_FORMAT.NUMBER,
  [SOLVER_KIND.KNAPSACK_01_ITEMS]: FINAL_FORMAT.SEQUENCE,
  [SOLVER_KIND.KMP_PREFIX]: FINAL_FORMAT.SEQUENCE,
  [SOLVER_KIND.PRIM_ORDER]: FINAL_FORMAT.EDGE_LIST,
  [SOLVER_KIND.MST_EDGE_THRESHOLD]: FINAL_FORMAT.NUMBER,
  [SOLVER_KIND.HUFFMAN_AVG_BITS]: FINAL_FORMAT.NUMBER,
  [SOLVER_KIND.BFS_ORDER]: FINAL_FORMAT.SEQUENCE,
  [SOLVER_KIND.DFS_ORDER]: FINAL_FORMAT.SEQUENCE,
};

/** Where a template stands: never saved, saved but not reviewed, or reviewed. */
export const TEMPLATE_STATUS = {
  UNSAVED: "unsaved",
  DRAFT: "draft",
  CONFIRMED: "confirmed",
} as const;

/** One template status. */
export type TemplateStatus = (typeof TEMPLATE_STATUS)[keyof typeof TEMPLATE_STATUS];

/** Why a draft cannot be saved yet; each code has a message under `exams.issues`. */
export const TEMPLATE_ISSUE = {
  DURATION_RANGE: "durationRange",
  CAP_POSITIVE: "capPositive",
  CAP_ABOVE_TOTAL: "capAboveTotal",
  RULE_EMPTY: "ruleEmpty",
  TOPIC_REQUIRED: "topicRequired",
  CHOOSE_K_RANGE: "chooseKRange",
  LABEL_REQUIRED: "labelRequired",
  PATTERN_REQUIRED: "patternRequired",
  POINTS_RANGE: "pointsRange",
  SUB_PART_SUM: "subPartSum",
  FINAL_FORMAT_REQUIRED: "finalFormatRequired",
} as const;

/** One template issue code. */
export type TemplateIssueCode = (typeof TEMPLATE_ISSUE)[keyof typeof TEMPLATE_ISSUE];

/** Problems of a field nobody filled yet, which wait until it is left or a save is tried. */
export const TEMPLATE_EMPTY_ISSUES: ReadonlySet<TemplateIssueCode> = new Set([
  TEMPLATE_ISSUE.RULE_EMPTY,
  TEMPLATE_ISSUE.TOPIC_REQUIRED,
  TEMPLATE_ISSUE.PATTERN_REQUIRED,
]);

/** Under this many minutes left, the exam timer turns to its warning colour. */
export const EXAM_TIME_WARNING_MINUTES = 15;
/** The exam timer ticks once a second. */
export const EXAM_TICK_MS = 1000;
/** Maximum number of weak topics highlighted under "what to study next" in exam results. */
export const STUDY_NEXT_MAX_GAPS = 3;
/** Open or lost exam points are rounded to 1/100 of a point, which hides float noise. */
export const EXAM_POINTS_ROUND_FACTOR = 100;

/** Route patterns owned by the mock-exam flow (relative to the course route). */
export const EXAM_ROUTE_PATTERNS = {
  mockExamCover: "exams/:examId",
} as const;

/** Route builders for mock-exam sub-pages, kept beside their patterns so links stay in sync. */
export const EXAM_ROUTES = {
  mockExamCover: (courseId: number, examId: number) => `/courses/${courseId}/exams/${examId}`,
} as const;
