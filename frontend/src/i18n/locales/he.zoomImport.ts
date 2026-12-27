/**
 * Hebrew strings of the Zoom import page and the bookmarklet, kept apart to hold he.ts under the
 * file length limit. he.ts includes them as `zoomImport`, so keys stay type-checked there.
 */
const zoomImport = {
  title: "ייבוא תמלולים מ-Zoom",
  intro:
    "מייבאים את התמלול של הקלטת Zoom ישר ל-KitzurHub, בלחיצה אחת ובלי להוריד קבצים. שני צעדים:",
  phoneNotice:
    "ייבוא מהיר עם סימנייה מ-Zoom זמין ממחשב. מהטלפון אפשר להעלות קובץ תמלול ישירות לקורס:",
  installPhase: "התקנה, פעם אחת",
  usePhase: "שימוש, בכל הרצאה",
  dragTitle: "גוררים את הכפתור לסרגל הסימניות",
  dragNote:
    'מציגים את סרגל הסימניות (Ctrl+Shift+B, במק Cmd+Shift+B) וגוררים אליו את הכפתור "שליחה ל-KitzurHub".',
  bar: "סרגל הסימניות",
  clickTitle: "לוחצים על הסימנייה בדף ההקלטה",
  clickNote:
    "פותחים ב-Zoom הקלטה שיש לה תמלול ולוחצים על הסימנייה. התמלול יגיע לכאן, ובוחרים לאיזה קורס לייבא.",
  zoomPage: "הקלטה ב-Zoom",
  bookmarklet: "שליחה ל-KitzurHub",
  dragHint: "גוררים לסרגל הסימניות, לא לוחצים כאן",
  clipTitle: "כך זה נראה, מההתחלה ועד הסוף",
  clipAlt:
    "הדגמה: גוררים את הכפתור לסרגל הסימניות, לוחצים על הסימנייה בהקלטה ב-Zoom, בוחרים קורס, וההרצאה מופיעה בקורס",
  back: "חזרה לדף הבית",
  uploadFile: "העלאת קובץ תמלול",
  showSteps: "צעדי ההתקנה",
  progress: "שלבי הייבוא",
  stepSent: "שליחה מ-Zoom",
  stepCourse: "בחירת קורס",
  stepDone: "ההרצאה בקורס",
  stepComplete: "הושלם",
  arrived: "התמלול הגיע בהצלחה",
  arrivedHint: "נשאר רק לבחור קורס וללחוץ על ייבוא.",
  length: "משך {{clock}}",
  invalid: "בקישור אין תמלול שאפשר לקרוא. לחצו שוב על הסימנייה מדף ההקלטה ב-Zoom.",
  lines_one: "שורת תמלול אחת",
  lines_two: "שתי שורות תמלול",
  lines_other: "{{count}} שורות תמלול",
  course: "לאיזה קורס לייבא",
  noCourses: "כדי לייבא הרצאה צריך קודם קורס.",
  createCourse: "יצירת קורס",
  import: "ייבוא ההרצאה",
  imported: "ההרצאה יובאה בהצלחה",
  exists: "ההרצאה כבר נמצאת בקורס",
  inCourse: "בקורס",
  nextHint: "אפשר לקרוא את התמלול, לשאול עליו שאלות או להפיק ממנו סיכום.",
  allLectures: "לכל ההרצאות בקורס",
  notZoom: "הסימנייה עובדת רק בדף של הקלטה ב-Zoom (כתובת שמסתיימת ב-zoom.us).",
  noId: "לא מצאנו את מזהה ההקלטה בדף. רעננו, חכו שהנגן ייטען ונסו שוב.",
  failed: "Zoom לא החזיר את פרטי ההקלטה. בדקו שאתם מחוברים ונסו שוב.",
  noTranscript: "להקלטה הזאת אין תמלול ב-Zoom.",
  tooLong: "התמלול ארוך מדי להעברה ישירה מ-Zoom.",
} as const;

export default zoomImport;
