/**
 * Hebrew strings of the course-wide exam radar on the exams page, kept apart so
 * `he.exams.ts` stays small.
 */
const radar = {
  title: "זה יהיה במבחן",
  intro:
    "רגעים מההרצאות שבהם המרצה רמז על המבחן. הנושאים האלה מקבלים משקל גבוה יותר במבחנים לדוגמה.",
  show: "הצג רדאר",
  hide: "הסתר רדאר",
  empty: "עוד לא נותחו הרצאות בקורס. נתחו הרצאה כדי למלא את רדאר המבחן.",
  topics: "משקל הנושאים",
  all: "הכל",
  hitCount_one: "רגע אחד",
  hitCount_two: "שני רגעים",
  hitCount_other: "{{count}} רגעים",
  hits: "רגעים מההרצאות",
  rewatch: "▶ {{time}}",
  rewatchLabel: "צפייה ב{{lecture}} ב-{{time}}",
  signals: {
    explicit_exam: "נאמר שיהיה במבחן",
    emphasis: "הדגשה",
    common_trap: "מלכודת נפוצה",
    student_qa: "שאלת סטודנט",
  },
} as const;

export default radar;
