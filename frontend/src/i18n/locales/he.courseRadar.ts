/**
 * Hebrew strings of the course-wide exam hints on the exams page, kept apart so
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
  title: "רמזים למבחן",
  intro: "מה שהמרצה רמז בהרצאות שיהיה במבחן. הנושאים האלה מקבלים משקל גבוה יותר במבחנים לדוגמה.",
  show: "הצגת הרמזים",
  hide: "הסתרת הרמזים",
  empty: "עוד לא סוכמו הרצאות בקורס. סכמו הרצאה, והרמזים שהמרצה נתן יופיעו כאן.",
  noHits: "עוד לא נמצאו רמזים למבחן בהרצאות שסוכמו. רמזים מהרצאות נוספות יופיעו כאן.",
  topics: "משקל הנושאים",
  all: "הכל",
  hitCount_one: "רמז אחד",
  hitCount_two: "שני רמזים",
  hitCount_other: "{{count}} רמזים",
  hits: "רמזים מההרצאות",
  rewatch: "▶ {{time}}",
  rewatchLabel: "לקטע בתמלול של {{lecture}} ב-{{time}}",
  signals: RADAR_SIGNAL_LABELS,
  askedInClass: "נשאל בכיתה",
} as const;

export default radar;
