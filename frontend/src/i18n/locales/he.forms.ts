/**
 * Hebrew strings for dirty-form confirmation, upload retries, date hints and safe course deletion.
 */
const forms = {
  discard: {
    title: "לסגור בלי לשמור?",
    message: "יש שינויים שלא נשמרו. אם תסגרו עכשיו, הם יאבדו.",
    keepEditing: "המשך עריכה",
    discard: "סגירה בלי שמירה",
  },
  upload: {
    retryFile: "נסו שוב: {{name}}",
    retryAllFailed: "נסו שוב את כל מה שנכשל",
  },
  materials: {
    fromPages_one: "מעמוד אחד",
    fromPages_two: "משני עמודים",
    fromPages_other: "מ-{{count}} עמודים",
  },
  date: {
    formatHint: "יום/חודש/שנה",
    dateTimeHint: "יום/חודש/שנה · שעה",
    incomplete: "התאריך לא מלא. השלימו את כל החלקים או נקו את השדה.",
  },
  number: {
    range: "הזינו מספר בין {{min}} ל-{{max}}.",
    year: "הזינו שנה בין {{min}} ל-{{max}}.",
  },
  courseDelete: {
    emptyNote: 'למחוק את "{{name}}"? אין כרגע תכנים בקורס, אך המחיקה היא לצמיתות.',
    listLabel: "מה יימחק עם הקורס",
    codeLabel: "הקלידו את קוד הקורס ({{code}}) כדי לאשר מחיקה",
    lectures_one: "הרצאה אחת",
    lectures_two: "שתי הרצאות",
    lectures_other: "{{count}} הרצאות",
    lecturesUnknown: "הרצאות ותמלולים",
    materials_one: "קובץ חומר אחד",
    materials_two: "שני קבצי חומר",
    materials_other: "{{count}} קבצי חומר",
    materialsUnknown: "חומרי הקורס",
    tasks_one: "משימה אחת",
    tasks_two: "שתי משימות",
    tasks_other: "{{count}} משימות",
    tasksUnknown: "משימות",
    questions_one: "שאלת תרגול אחת",
    questions_two: "שתי שאלות תרגול",
    questions_other: "{{count}} שאלות תרגול",
    questionsUnknown: "שאלות תרגול",
    mockExams_one: "מבחן לדוגמה אחד",
    mockExams_two: "שני מבחנים לדוגמה",
    mockExams_other: "{{count}} מבחנים לדוגמה",
    mockExamsUnknown: "מבחנים לדוגמה",
  },
} as const;

export default forms;
