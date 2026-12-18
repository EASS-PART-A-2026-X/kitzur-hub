/**
 * Hebrew strings of the course tasks screen and task rows, kept apart so `he.ts` stays small.
 */
const tasks = {
  new: "משימה חדשה",
  edit: "עריכת משימה",
  empty: "אין משימות כאן. הוסיפו את ההגשה הקרובה כדי לא לפספס אותה.",
  emptyAction: "הוספת משימה",
  listLabel: "רשימת המשימות",
  actions: "פעולות: {{title}}",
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
  jumpLabel: "מעבר לציטוט המשימה בדקה {{time}}",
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
    doing: "בעבודה",
    done: "הושלם",
  },
} as const;

export default tasks;
