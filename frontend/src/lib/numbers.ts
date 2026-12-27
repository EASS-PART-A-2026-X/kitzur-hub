/**
 * Pure helpers for numbers typed into forms.
 */
import { EXAM_YEAR_MAX, EXAM_YEAR_MIN } from "../config/exams";

/**
 * Whether a number lies between two limits, both included.
 *
 * @param value The number; NaN is never in range.
 * @param min Lowest allowed value.
 * @param max Highest allowed value.
 * @returns True when it is allowed.
 */
export function inRange(value: number, min: number, max: number): boolean {
  return value >= min && value <= max;
}

/**
 * Whether a past exam's optional year can be saved.
 *
 * @param year The typed year, or null when left empty.
 * @returns True for an empty or an allowed year.
 */
export function isExamYearValid(year: number | null): boolean {
  return year === null || inRange(year, EXAM_YEAR_MIN, EXAM_YEAR_MAX);
}
