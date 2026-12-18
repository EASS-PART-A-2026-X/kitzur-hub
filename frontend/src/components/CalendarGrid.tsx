/**
 * The month grid: weekday names, then one button per day with a marker for tasks and exams.
 */
import { useTranslation } from "react-i18next";
import type { CalendarItem } from "../api/types";
import { WEEKDAY_KEYS } from "../config/calendar";
import { dayMarker, dayOfMonth, formatDayHeading, type Month, monthCells } from "../lib/calendar";

interface CalendarGridProps {
  /** The month on screen. */
  month: Month;
  /** Today's date ("YYYY-MM-DD"). */
  today: string;
  /** The selected day. */
  selected: string;
  /** Every item, grouped by date. */
  byDate: Map<string, CalendarItem[]>;
  /** Select a day. */
  onSelect: (date: string) => void;
}

/**
 * Render the grid of one month, Sunday in the first (rightmost) column.
 *
 * @param props The month, today, the selection, the items and the select callback.
 * @returns The grid.
 */
export function CalendarGrid({ month, today, selected, byDate, onSelect }: CalendarGridProps) {
  const { t, i18n } = useTranslation();
  return (
    <div className="kh-cal-grid">
      {WEEKDAY_KEYS.map((key) => (
        <span key={key} className="kh-cal-weekday">
          {t(`calendar.weekdays.${key}`)}
        </span>
      ))}
      {monthCells(month).map(({ key, date }) => {
        if (date === null) return <span key={key} aria-hidden />;
        const marker = dayMarker(byDate.get(date) ?? [], today);
        const heading = formatDayHeading(date, i18n.language);
        return (
          <button
            key={key}
            type="button"
            className="kh-cal-day"
            aria-pressed={date === selected}
            aria-current={date === today ? "date" : undefined}
            aria-label={
              marker
                ? t("calendar.dayWithMarker", {
                    day: heading,
                    marker: t(`calendar.markers.${marker}`),
                  })
                : heading
            }
            data-marker={marker ?? undefined}
            onClick={() => onSelect(date)}
          >
            <span className="kh-cal-num">{dayOfMonth(date)}</span>
            <span className="kh-cal-dot" aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
