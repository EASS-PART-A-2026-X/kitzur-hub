/**
 * Hebrew strings of the course tasks screen and task rows, kept apart so `he.ts` stays small.
 */
const tasks = {
  new: "משימה חדשה",
  edit: "עריכת משימה",
  empty: "אין כאן משימות. הוסיפו את ההגשה הקרובה כדי לא לפספס אותה.",
  emptySection: {
    todo: "אין משימות שמחכות לכם.",
    doing: "עוד לא התחלתם משימה.",
    done: "כאן יופיעו המשימות שתסיימו.",
  },
  showAllDone: "הצגת כל {{count}} המשימות שבוצעו",
  statusChanged: 'המשימה "\u2068{{title}}\u2069" עברה ל"{{status}}".',
  actions: "פעולות: {{title}}",
  finish: "סיימתי",
  finishLabel: "סיימתי: {{title}}",
  start: "התחלתי",
  startLabel: "התחלתי: {{title}}",
  reopen: "פתיחה מחדש",
  reopenLabel: "פתיחה מחדש: {{title}}",
  backToTodo: 'החזרה ל"לביצוע"',
  addToCalendar: "הוספה ליומן",
  googleCalendar: "Google Calendar",
  downloadIcs: "הורדת קובץ יומן (ics)",
  created: "המשימה נוספה.",
  saved: "המשימה נשמרה.",
  deleted: "המשימה נמחקה.",
  deleteTitle: "מחיקת משימה",
  deleteConfirm: 'למחוק את "{{title}}"?',
  noDueDate: "ללא מועד",
  weight: "{{weight}}% מהציון",
  fromLecture: "מההרצאה",
  showQuote: "הצגת הציטוט",
  hideQuote: "הסתרת הציטוט",
  jump: "▶ {{time}}",
  jumpLabel: "מעבר לרגע שבו הוזכרה המשימה ({{time}})",
  fields: {
    title: "כותרת",
    kind: "סוג",
    dueAt: "מועד הגשה",
    weight: "משקל בציון (%)",
    status: "סטטוס",
  },
  kinds: {
    hw: "תרגיל",
    project: "פרויקט",
    exam: "מבחן",
    quiz: "בוחן",
    other: "אחר",
  },
  statuses: {
    todo: "לביצוע",
    doing: "בתהליך",
    done: "בוצע",
  },
} as const;

export default tasks;
