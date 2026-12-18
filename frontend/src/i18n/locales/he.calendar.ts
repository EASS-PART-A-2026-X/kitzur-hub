/**
 * Hebrew strings of the month calendar and its day agenda, kept apart so `he.ts` stays small.
 */
const calendar = {
  title: "לוח שנה ומשימות",
  previousMonth: "החודש הקודם",
  nextMonth: "החודש הבא",
  dayWithMarker: "{{day}}, {{marker}}",
  show: "הצגת לוח השנה",
  hide: "הסתרת לוח השנה",
  markers: {
    exam: "יש מבחן ביום הזה",
    overdue: "יש משימה באיחור ביום הזה",
    task: "יש משימה ביום הזה",
  },
  weekdays: {
    sun: "יום א'",
    mon: "יום ב'",
    tue: "יום ג'",
    wed: "יום ד'",
    thu: "יום ה'",
    fri: "יום ו'",
    sat: "שבת",
  },
  agendaEmpty: "אין משימות או מבחנים ביום הזה.",
} as const;

export default calendar;
