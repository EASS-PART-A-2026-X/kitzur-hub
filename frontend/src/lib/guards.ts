/**
 * Type guards for values the UI gets back as plain strings (Select, SegmentedControl, URL
 * params), built on the generated value lists so a new enum value is accepted automatically.
 */
import { MaterialKindValues, QuestionTypeValues, TaskStatusValues } from "../api/generated";
import type { MaterialKind, QuestionType, TaskStatus } from "../api/types";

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
 * @returns True when it is a practice question type.
 */
export function isQuestionType(value: unknown): value is QuestionType {
  return isOneOf(QuestionTypeValues, value);
}

/**
 * @param value Any parsed JSON value.
 * @returns True when it is a plain object, so its keys can be read.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
