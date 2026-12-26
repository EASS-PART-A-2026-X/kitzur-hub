/**
 * Hebrew strings of the course-wide exam radar on the exams page, kept apart so
 * `he.exams.ts` stays small.
 */

/** What each radar signal kind is called, on the lecture page and in the course radar. */
export const RADAR_SIGNAL_LABELS = {
  explicit_exam: "נאמר שיופיע במבחן",
  emphasis: "הודגש במיוחד",
  common_trap: "טעות נפוצה",
  student_qa: "שאלה מהכיתה",
} as const;

const radar = {
  title: "זה יהיה במבחן",
  intro:
    "רגעים מההרצאות שבהם המרצה רמז מה יהיה במבחן. הנושאים האלה מקבלים משקל גבוה יותר במבחנים לדוגמה.",
  show: "הצגת הרדאר",
  hide: "הסתרת הרדאר",
  empty: "עוד לא נותחו הרצאות בקורס. נתחו הרצאה והרדאר יתמלא.",
  topics: "משקל הנושאים",
  all: "הכל",
  hitCount_one: "רגע אחד",
  hitCount_two: "שני רגעים",
  hitCount_other: "{{count}} רגעים",
  hits: "רגעים מההרצאות",
  rewatch: "▶ {{time}}",
  rewatchLabel: "לקטע בתמלול של {{lecture}} ב-{{time}}",
  signals: RADAR_SIGNAL_LABELS,
} as const;

export default radar;
