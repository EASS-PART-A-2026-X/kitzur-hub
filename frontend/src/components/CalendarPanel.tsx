/**
 * The month calendar with its day agenda, shown in the Control Center.
 */
import { IconCalendar } from "@tabler/icons-react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CalendarItem } from "../api/types";
import { ICON_SIZE, SKELETON_ROWS } from "../config/constants";
import {
  itemsByDate,
  type Month,
  monthOf,
  openingDay,
  sameMonth,
  shiftMonth,
} from "../lib/calendar";
import { todayInIsrael } from "../lib/dates";
import { CalendarAgenda } from "./CalendarAgenda";
import { CalendarGrid } from "./CalendarGrid";
import { CalendarMonthBar } from "./CalendarMonthBar";
import { QueryState } from "./QueryState";

interface CalendarPanelProps {
  /** Dated tasks and exams to show. */
  calendar: UseQueryResult<CalendarItem[]>;
}

/**
 * Render the calendar: today's month and today's agenda first, then each month's first busy day.
 *
 * @param props The calendar query.
 * @returns The calendar section.
 */
export function CalendarPanel({ calendar }: CalendarPanelProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const today = todayInIsrael();
  const [month, setMonth] = useState(() => monthOf(today));
  // The day the student picked in this month; null shows the month's opening day.
  const [picked, setPicked] = useState<string | null>(null);

  /** Show a month and drop the picked day, which belongs to the month before. */
  const showMonth = (next: Month) => {
    setMonth(next);
    setPicked(null);
  };

  return (
    <section className="kh-cal kh-home-panel" aria-labelledby={headingId}>
      <h2 id={headingId} className="kh-cal-title">
        <IconCalendar size={ICON_SIZE.TEXT} aria-hidden />
        {t("calendar.title")}
      </h2>
      <CalendarMonthBar
        month={month}
        onShift={(delta) => showMonth(shiftMonth(month, delta))}
        onToday={sameMonth(month, monthOf(today)) ? null : () => showMonth(monthOf(today))}
      />
      <QueryState query={calendar} skeletonRows={SKELETON_ROWS.SHORT}>
        {(items) => {
          const byDate = itemsByDate(items);
          const selected = picked ?? openingDay(month, items, today);
          const monthIsEmpty = !items.some((item) => sameMonth(month, monthOf(item.date)));
          return (
            <>
              <CalendarGrid
                month={month}
                today={today}
                selected={selected}
                byDate={byDate}
                onSelect={setPicked}
              />
              <CalendarAgenda
                date={selected}
                items={byDate.get(selected) ?? []}
                monthIsEmpty={monthIsEmpty}
                today={today}
                showCourse
              />
            </>
          );
        }}
      </QueryState>
    </section>
  );
}
