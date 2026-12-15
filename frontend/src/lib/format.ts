/**
 * Small display formatters.
 */
import type { TFunction } from "i18next";

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
/** Minutes and seconds are always shown with two digits ("1:05"). */
const CLOCK_FIELD_WIDTH = 2;
/** Points are halves and quarters at most, so two decimals show any of them exactly. */
const POINTS_DECIMALS = 2;

/**
 * Format seconds as H:MM:SS (or M:SS under an hour), like a video player.
 *
 * @param totalSeconds Non-negative number of seconds.
 * @returns The formatted time.
 */
export function formatClock(totalSeconds: number): string {
  const whole = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(whole / SECONDS_PER_HOUR);
  const minutes = Math.floor((whole % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const seconds = String(whole % SECONDS_PER_MINUTE).padStart(CLOCK_FIELD_WIDTH, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(CLOCK_FIELD_WIDTH, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

/**
 * Describe how far a deadline is, in the same words as the task list.
 *
 * @param t Translation function.
 * @param days Calendar days until the deadline (negative when overdue).
 * @returns The relative label.
 */
export function relativeDays(t: TFunction, days: number): string {
  if (days === 0) return t("deadline.today");
  if (days === 1) return t("deadline.tomorrow");
  if (days > 0) return t("deadline.inDays", { count: days });
  return t("deadline.overdue", { count: -days });
}

/**
 * Round a number and drop trailing zeros: 0.30000000000000004 becomes 0.3.
 *
 * @param value Any finite number.
 * @param decimals How many decimals to keep at most.
 * @returns The formatted number.
 */
export function formatDecimal(value: number, decimals: number): string {
  return String(Number(value.toFixed(decimals)));
}

/**
 * Format points without trailing zeros: 4, 2.5, 0.25.
 *
 * @param points A non-negative number of points.
 * @returns The formatted number.
 */
export function formatPoints(points: number): string {
  return formatDecimal(points, POINTS_DECIMALS);
}
