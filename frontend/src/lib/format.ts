/**
 * Small display formatters.
 */
import type { TFunction } from "i18next";

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
/** Minutes and seconds are always shown with two digits ("1:05"). */
const CLOCK_FIELD_WIDTH = 2;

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
