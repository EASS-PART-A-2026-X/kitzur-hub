/**
 * The day agenda under the month grid: the selected day's full date and its items.
 */
import { useTranslation } from "react-i18next";
import type { CalendarItem } from "../api/types";
import { formatDayHeading } from "../lib/calendar";
import { CalendarAgendaItem } from "./CalendarAgendaItem";

interface CalendarAgendaProps {
  /** The selected day ("YYYY-MM-DD"). */
  date: string;
  /** That day's items, in display order. */
  items: CalendarItem[];
  /** Nothing is dated in the whole month, so the empty text can say so. */
  monthIsEmpty: boolean;
  /** Today's date, to mark overdue tasks. */
  today: string;
  /** Show each item's course. */
  showCourse: boolean;
}

/**
 * Render the agenda of one day.
 *
 * @param props The day, its items, today and whether to show courses.
 * @returns The agenda.
 */
export function CalendarAgenda({
  date,
  items,
  monthIsEmpty,
  today,
  showCourse,
}: CalendarAgendaProps) {
  const { t, i18n } = useTranslation();
  return (
    <div className="kh-cal-agenda" aria-live="polite">
      <div key={date} className="kh-cal-agenda-body kh-card-enter">
        <h3 className="kh-cal-agenda-title">{formatDayHeading(date, i18n.language)}</h3>
        {items.length === 0 ? (
          <p className="kh-muted kh-small">
            {t(monthIsEmpty ? "calendar.monthEmpty" : "calendar.agendaEmpty")}
          </p>
        ) : (
          <ul className="kh-cal-items">
            {items.map((item) => (
              <li key={item.id}>
                <CalendarAgendaItem item={item} today={today} showCourse={showCourse} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
