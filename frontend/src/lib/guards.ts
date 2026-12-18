/**
 * Type guards for values the UI gets back as plain strings (Select, SegmentedControl, URL
 * params), built on the generated value lists so a new enum value is accepted automatically.
 */
import {
  AnswerTypeValues,
  ExamTermValues,
  FinalFormatValues,
  GradingErrorCodeValues,
  LinkImportReasonValues,
  MaterialKindValues,
  SolverKindValues,
  StimulusKindValues,
  TaskStatusValues,
} from "../api/generated";
import type {
  AnswerType,
  ExamTerm,
  FinalFormat,
  GradingProblem,
  LinkImportReason,
  MaterialKind,
  SolverKind,
  StimulusKind,
  TaskStatus,
} from "../api/types";
import { LECTURE_TAB, type LectureTab } from "../config/constants";

/**
 * Check that a value is one of a fixed list.
 *
 * @param values The allowed values.
 * @param value The value to check.
 * @returns True when `value` is in `values`.
 */
function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return values.some((allowed) => allowed === value);
}

/**
 * @param value A value from the UI.
 * @returns True when it is a task status.
 */
export function isTaskStatus(value: unknown): value is TaskStatus {
  return isOneOf(TaskStatusValues, value);
}

/**
 * @param value A value from the UI.
 * @returns True when it is a material kind.
 */
export function isMaterialKind(value: unknown): value is MaterialKind {
  return isOneOf(MaterialKindValues, value);
}

/**
 * @param value A value from the UI.
 * @returns True when it is a practice answer type.
 */
export function isAnswerType(value: unknown): value is AnswerType {
  return isOneOf(AnswerTypeValues, value);
}

/**
 * @param value A value from the UI.
 * @returns True when it is a past exam's term.
 */
export function isExamTerm(value: unknown): value is ExamTerm {
  return isOneOf(ExamTermValues, value);
}

/**
 * @param value A value from the UI.
 * @returns True when it is a final answer format.
 */
export function isFinalFormat(value: unknown): value is FinalFormat {
  return isOneOf(FinalFormatValues, value);
}

/**
 * @param value A value from the UI.
 * @returns True when it is a solver kind.
 */
export function isSolverKind(value: unknown): value is SolverKind {
  return isOneOf(SolverKindValues, value);
}

/**
 * @param value A value from the UI.
 * @returns True when it is a stimulus kind.
 */
export function isStimulusKind(value: unknown): value is StimulusKind {
  return isOneOf(StimulusKindValues, value);
}

/**
 * @param value A value from the UI.
 * @returns True when it is a lecture page tab.
 */
export function isLectureTab(value: unknown): value is LectureTab {
  return isOneOf(Object.values(LECTURE_TAB), value);
}

/**
 * @param value Any parsed JSON value.
 * @returns True when it is a plain object, so its keys can be read.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * @param value The `detail` of an error response.
 * @returns True when it names the part an answer failed on and a known grading error code.
 */
export function isGradingProblem(value: unknown): value is GradingProblem {
  return (
    isRecord(value) &&
    isOneOf(GradingErrorCodeValues, value.code) &&
    typeof value.part_id === "string" &&
    typeof value.message === "string"
  );
}

/**
 * @param value The `detail` of an error response.
 * @returns The reason a lecture link could not be imported, or null when it names none.
 */
export function linkImportReason(value: unknown): LinkImportReason | null {
  return isRecord(value) && isOneOf(LinkImportReasonValues, value.reason) ? value.reason : null;
}
