/**
 * The month calendar with its day agenda, shared by the course rail and the Control Center.
 */
import { IconCalendar } from "@tabler/icons-react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CalendarItem } from "../api/types";
import { CALENDAR_VARIANT, type CalendarVariant } from "../config/calendar";
import { ICON_SIZE, SKELETON_ROWS } from "../config/constants";
import { itemsByDate, monthOf, sameMonth, shiftMonth } from "../lib/calendar";
import { todayInIsrael } from "../lib/dates";
import { CalendarAgenda } from "./CalendarAgenda";
import { CalendarGrid } from "./CalendarGrid";
import { CalendarMonthBar } from "./CalendarMonthBar";
import { QueryState } from "./QueryState";

interface CalendarPanelProps {
  /** Dated tasks and exams to show. */
  calendar: UseQueryResult<CalendarItem[]>;
  /** The course rail, or wide in the Control Center (which also tags items with their course). */
  variant: CalendarVariant;
}

/**
 * Render the calendar: today's month and today's agenda first.
 *
 * @param props The calendar query and the placement.
 * @returns The calendar section.
 */
export function CalendarPanel({ calendar, variant }: CalendarPanelProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const today = todayInIsrael();
  const [month, setMonth] = useState(() => monthOf(today));
  const [selected, setSelected] = useState(today);

  /** Show today's month with today selected. */
  const jumpToToday = () => {
    setMonth(monthOf(today));
    setSelected(today);
  };

  return (
    <section className="kh-cal" data-variant={variant} aria-labelledby={headingId}>
      <h2 id={headingId} className="kh-cal-title">
        <IconCalendar size={ICON_SIZE.TEXT} aria-hidden />
        {t("calendar.title")}
      </h2>
      <CalendarMonthBar
        month={month}
        onShift={(delta) => setMonth(shiftMonth(month, delta))}
        onToday={sameMonth(month, monthOf(today)) ? null : jumpToToday}
      />
      <QueryState query={calendar} skeletonRows={SKELETON_ROWS.SHORT}>
        {(items) => {
          const byDate = itemsByDate(items);
          return (
            <>
              <CalendarGrid
                month={month}
                today={today}
                selected={selected}
                byDate={byDate}
                onSelect={setSelected}
              />
              <CalendarAgenda
                date={selected}
                items={byDate.get(selected) ?? []}
                today={today}
                showCourse={variant === CALENDAR_VARIANT.WIDE}
              />
            </>
          );
        }}
      </QueryState>
    </section>
  );
}
