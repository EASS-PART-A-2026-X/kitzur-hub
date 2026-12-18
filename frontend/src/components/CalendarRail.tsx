/**
 * The course calendar as a rail beside every course page, folded by default on narrow screens.
 */
import { UnstyledButton } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconCalendar } from "@tabler/icons-react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CalendarItem } from "../api/types";
import { CALENDAR_RAIL_FOLD_QUERY, CALENDAR_VARIANT } from "../config/calendar";
import { ICON_SIZE } from "../config/constants";
import { CalendarPanel } from "./CalendarPanel";

/**
 * Render the rail with its show and hide button.
 *
 * Developer note: until the user picks, the screen width decides, so mock exams and practice
 * keep their full width on laptops and phones; after a click the choice wins.
 *
 * @param props The course's calendar query.
 * @returns The rail.
 */
export function CalendarRail({ calendar }: { calendar: UseQueryResult<CalendarItem[]> }) {
  const { t } = useTranslation();
  const narrow = useMediaQuery(CALENDAR_RAIL_FOLD_QUERY);
  const [choice, setChoice] = useState<boolean | null>(null);
  const open = choice ?? !narrow;
  const panelId = useId();
  return (
    <aside className="kh-cal-rail" data-open={open || undefined} aria-label={t("calendar.title")}>
      <UnstyledButton
        className="kh-cal-rail-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setChoice(!open)}
      >
        <IconCalendar size={ICON_SIZE.TEXT} aria-hidden />
        {open ? t("calendar.hide") : t("calendar.show")}
      </UnstyledButton>
      <div id={panelId}>
        {open && <CalendarPanel calendar={calendar} variant={CALENDAR_VARIANT.RAIL} />}
      </div>
    </aside>
  );
}
