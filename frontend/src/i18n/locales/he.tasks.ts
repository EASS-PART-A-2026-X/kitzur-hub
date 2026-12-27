/**
 * Hebrew strings of the course tasks screen and task rows, kept apart so `he.ts` stays small.
 */
const tasks = {
  new: "משימה חדשה",
  edit: "עריכת משימה",
  empty: "אין כאן משימות. הוסיפו את ההגשה הקרובה כדי לא לפספס אותה.",
  emptyFiltered: 'אין משימות בסטטוס "{{status}}".',
  showAll: "הצגת כל המשימות",
  listLabel: "רשימת המשימות",
  allDone: "אין משימות פתוחות.",
  doneGroup: "משימות שבוצעו ({{count}})",
  doneListLabel: "רשימת המשימות שבוצעו",
  statusChanged: 'המשימה "\u2068{{title}}\u2069" סומנה כ"{{status}}".',
  actions: "פעולות: {{title}}",
  markDone: "סימון כבוצע: {{title}}",
  markOpen: "פתיחה מחדש: {{title}}",
  addToCalendar: "הוספה ליומן: {{title}}",
  googleCalendar: "Google Calendar",
  downloadIcs: "הורדת קובץ יומן (ics)",
  created: "המשימה נוספה.",
  saved: "המשימה נשמרה.",
  deleted: "המשימה נמחקה.",
  deleteTitle: "מחיקת משימה",
  deleteConfirm: 'למחוק את "{{title}}"?',
  filterLabel: "סינון לפי סטטוס",
  filterAll: "הכל",
  noDueDate: "ללא מועד",
  weight: "{{weight}}% מהציון",
  fromLecture: "מההרצאה",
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
