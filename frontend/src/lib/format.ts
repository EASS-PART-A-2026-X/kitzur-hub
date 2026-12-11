/**
 * Small display formatters.
 */
import type { TFunction } from "i18next";

/**
 * Format seconds as H:MM:SS (or M:SS under an hour), like a video player.
 *
 * @param totalSeconds Non-negative number of seconds.
 * @returns The formatted time.
 */
export function formatClock(totalSeconds: number): string {
  const whole = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const seconds = String(whole % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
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
