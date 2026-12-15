/**
 * Hebrew strings of the Zoom import page and the bookmarklet, kept apart to hold he.ts under the
 * file length limit. he.ts includes them as `zoomImport`, so keys stay type-checked there.
 */
const zoomImport = {
  title: "ייבוא תמלולים מ-Zoom",
  intro: "שני צעדים פשוטים, בלי להתקין כלום.",
  dragTitle: "גוררים את הכפתור לסרגל הסימניות",
  dragNote: "עושים את זה פעם אחת בלבד.",
  bar: "סרגל הסימניות",
  barHint: "לא רואים את הסרגל? Ctrl+Shift+B (במק: Cmd+Shift+B)",
  clickTitle: "לוחצים על הסימנייה בתוך ההקלטה",
  clickNote: "התמלול יגיע לכאן, ותבחרו לאיזה קורס.",
  zoomPage: "הקלטה ב-Zoom",
  bookmarklet: "שלח ל-Kitzur Hub",
  dragHint: "גוררים לסרגל הסימניות, לא לוחצים כאן",
  back: "חזרה ל-Kitzur Hub",
  arrived: "התמלול הגיע",
  invalid: "הקישור לא מכיל תמלול שאפשר לקרוא. הריצו את הסימנייה שוב מדף ההקלטה ב-Zoom.",
  lines_one: "שורת תמלול אחת",
  lines_two: "שתי שורות תמלול",
  lines_other: "{{count}} שורות תמלול",
  course: "לאיזה קורס לייבא",
  noCourses: "צריך קורס לפני שמייבאים הרצאה.",
  createCourse: "ליצירת קורס",
  import: "ייבוא ההרצאה",
  imported: 'ההרצאה "{{title}}" יובאה.',
  exists: "ההרצאה הזאת כבר קיימת בקורס, פתחתי אותה.",
  notZoom: "הסימנייה עובדת רק בדף של הקלטה ב-Zoom (כתובת שמסתיימת ב-zoom.us).",
  noId: "לא מצאתי את מזהה ההקלטה בדף. רעננו, חכו שהנגן ייטען ונסו שוב.",
  failed: "Zoom לא החזיר את פרטי ההקלטה. ודאו שאתם מחוברים ונסו שוב.",
  noTranscript: "להקלטה הזאת אין תמלול ב-Zoom.",
  tooLong: "התמלול ארוך מדי להעברה ישירה.",
} as const;

export default zoomImport;
