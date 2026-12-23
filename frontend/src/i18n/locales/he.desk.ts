/**
 * Hebrew strings of the course Desk, kept apart so `he.ts` stays small.
 */
const desk = {
  semester: "סמסטר",
  countdown: "ספירה לאחור למבחן",
  daysToExam_one: "יום למבחן",
  daysToExam_two: "ימים למבחן",
  daysToExam_other: "ימים למבחן",
  examToday: "המבחן היום",
  examPassed: "המבחן כבר עבר",
  noExamDate: "עוד לא נקבע תאריך מבחן",
  setExamDate: "הוספת תאריך מבחן",
  nextStep: "הצעד הבא",
  openTask: "מעבר למשימה",
  openLecture: "פתיחת ההרצאה",
  notOpened: "עוד לא נפתחה",
  practice: "התחלת תרגול",
  practiceTitle: "זמן טוב לתרגל",
  practiceFacts: "אין הגשות קרובות וכל ההרצאות כבר נפתחו. תרגול קצר יעזור לשמור על הקצב.",
  firstLectureTitle: "מתחילים מהרצאה אחת",
  firstLectureFacts: "מעלים תמלול או קישור, ומקבלים סיכום, תשובות מתוך ההרצאה ותרגול.",
  examsTitle: "תבנית המבחן מוכנה",
  examsFacts: "התבנית אושרה, אפשר לעבור למבחנים לדוגמה.",
  exams: "מעבר למבחנים לדוגמה",
  templateTitle: "נשאר לאשר את מבנה המבחן",
  templateFacts: "יש מבחני עבר או טיוטה של תבנית. אחרי שתאשרו אותה אפשר ליצור מבחנים לדוגמה.",
  template: "הכנת תבנית המבחן",
  syllabusButton: "סילבוס",
  stats: {
    lectures: "הרצאות",
    openTasks: "משימות פתוחות",
    materials: "חומרי קורס",
    mockExams: "מבחנים לדוגמה",
    filesCount: "{{count}} קבצים",
    examsAvailable: "{{count}} מוכנים",
    noneYet: "עוד אין",
  },
  toolsHeading: "כלים",
  lecturesHeading: "הרצאות",
  lecturesEmpty: "עוד אין הרצאות בקורס.",
  openLectureShort: "פתיחה",
  lectureColumns: {
    index: "#",
    topic: "נושא",
  },
} as const;

export default desk;
