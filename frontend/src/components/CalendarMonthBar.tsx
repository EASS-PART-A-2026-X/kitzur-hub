/**
 * The calendar's month bar: previous and next month buttons around the month name, and a
 * "today" jump while another month is shown.
 */
import { ActionIcon, UnstyledButton } from "@mantine/core";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE } from "../config/constants";
import { formatMonth, type Month } from "../lib/calendar";

interface CalendarMonthBarProps {
  /** The month on screen. */
  month: Month;
  /** Move the view by this many months. */
  onShift: (delta: number) => void;
  /** Jump back to today, or `null` while today's month is on screen. */
  onToday: (() => void) | null;
}

/**
 * Render the month bar.
 *
 * @param props The month and the navigation callbacks.
 * @returns The bar.
 */
export function CalendarMonthBar({ month, onShift, onToday }: CalendarMonthBarProps) {
  const { t, i18n } = useTranslation();
  return (
    <div className="kh-cal-bar">
      {/* RTL: the right arrow is the way back, the left arrow the way forward. */}
      <ActionIcon
        variant="subtle"
        aria-label={t("calendar.previousMonth")}
        onClick={() => onShift(-1)}
      >
        <IconChevronRight size={ICON_SIZE.TEXT} aria-hidden />
      </ActionIcon>
      <span className="kh-cal-month" aria-live="polite">
        {formatMonth(month, i18n.language)}
      </span>
      {onToday && (
        <UnstyledButton className="kh-cal-today" onClick={onToday}>
          {t("deadline.today")}
        </UnstyledButton>
      )}
      <ActionIcon variant="subtle" aria-label={t("calendar.nextMonth")} onClick={() => onShift(1)}>
        <IconChevronLeft size={ICON_SIZE.TEXT} aria-hidden />
      </ActionIcon>
    </div>
  );
}
