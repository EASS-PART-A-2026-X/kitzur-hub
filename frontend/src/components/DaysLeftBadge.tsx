/**
 * The time left until a deadline, as coloured text.
 */
import { useTranslation } from "react-i18next";
import { DEADLINE_SOON_DAYS } from "../config/constants";
import { daysUntil } from "../lib/dates";
import { relativeDays } from "../lib/format";

interface DaysLeftBadgeProps {
  /** Wall-clock deadline ("YYYY-MM-DDTHH:mm:ss"). */
  dueAt: string;
  /** Finished work shows no urgency. */
  done?: boolean;
}

/**
 * Red when overdue, bright when due within DEADLINE_SOON_DAYS, muted otherwise.
 *
 * @param props Deadline and completion state.
 * @returns The text, or null for finished tasks.
 */
export function DaysLeftBadge({ dueAt, done = false }: DaysLeftBadgeProps) {
  const { t } = useTranslation();
  if (done) return null;
  const days = daysUntil(dueAt);
  const tone = days < 0 ? "kh-error" : days <= DEADLINE_SOON_DAYS ? "kh-soon" : "kh-muted";
  return <span className={tone}>{relativeDays(t, days)}</span>;
}
