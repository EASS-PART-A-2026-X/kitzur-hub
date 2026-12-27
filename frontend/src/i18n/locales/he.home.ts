/**
 * Hebrew strings of the Control Center home page and its side column.
 */
const home = {
  title: "הקורסים שלי",
  lead: "כל הקורסים, ההגשות והמבחנים במקום אחד.",
  navLabel: "ניווט ראשי",
  chooseCourse: "בחירת קורס",
  lectures_one: "הרצאה אחת",
  lectures_two: "שתי הרצאות",
  lectures_other: "{{count}} הרצאות",
  openTasks_one: "משימה פתוחה אחת",
  openTasks_two: "שתי משימות פתוחות",
  openTasks_other: "{{count}} משימות פתוחות",
  nextStepHeading: "מה עושים עכשיו?",
  nextCourseHint: "המשך למידה בקורס האחרון שפתחתם.",
  nextCourseFallback: "כניסה ללוח הקורס.",
  openCourse: "פתיחת הקורס",
  examTitle: "מבחן בקורס {{course}}",
  prepareExam: "מעבר להכנה למבחן",
  missionsHeading: "המשימות של השבוע",
  missionsEmpty: "השבוע פנוי. אין הגשות או מבחנים קרובים, זמן טוב לחזרה ותרגול.",
  missionsClear: "השבוע פנוי, זמן טוב לחזרה ותרגול.",
  nextDeadline: "המועד הבא",
  courseNextDue: "ההגשה הבאה:",
  start: {
    lead: "מעלים הרצאה ומקבלים סיכום, תשובות לשאלות מתוך ההרצאה, תרגול ורמזים למבחן.",
    stepsLabel: "איך מתחילים",
    courseTitle: "יוצרים קורס",
    courseText: "שם, קוד וסמסטר. תאריך המבחן יכול לחכות.",
    lectureTitle: "מוסיפים הרצאה",
    lectureText: "מעלים תמלול, מדביקים קישור או מייבאים מ-Zoom.",
    studyTitle: "לומדים",
    studyText: "קוראים את הסיכום, שואלים שאלות ומתרגלים לקראת המבחן.",
  },
  missionsMore_one: "ועוד משימה אחת בלוח השנה",
  missionsMore_two: "ועוד שתי משימות בלוח השנה",
  missionsMore_other: "ועוד {{count}} משימות בלוח השנה",
} as const;

export default home;
