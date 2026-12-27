/**
 * Hebrew strings of the course-wide exam hints on the exams page, kept apart so
 * `he.exams.ts` stays small.
 */

/** What each hint category is called, on the lecture page and in the course radar. */
const HINT_CATEGORY_LABELS = {
  explicit_exam: "נאמר שיופיע במבחן",
  emphasis: "הודגש במיוחד",
  common_trap: "טעות נפוצה",
  student_qa: "שאלה מהכיתה",
  asked_in_class: "נשאל בכיתה",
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
  filter: "סינון הרמזים",
  shown_one: "מוצג רמז אחד מתוך {{total}}",
  shown_two: "מוצגים שני רמזים מתוך {{total}}",
  shown_other: "מוצגים {{count}} מתוך {{total}} רמזים",
  clear: "ניקוי הסינון",
  noMatch: "אין רמזים שמתאימים לסינון הזה. אפשר לבחור נושא אחר או לחזור לכל הרמזים.",
  showAll: "הצגת כל הרמזים",
  hitCount_one: "רמז אחד",
  hitCount_two: "שני רמזים",
  hitCount_other: "{{count}} רמזים",
  hits: "רמזים מההרצאות",
  rewatch: "▶ {{time}}",
  rewatchLabel: "לקטע בתמלול של {{lecture}} ב-{{time}}",
  signals: HINT_CATEGORY_LABELS,
} as const;

export default radar;
