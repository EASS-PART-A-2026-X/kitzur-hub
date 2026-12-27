/**
 * Hebrew strings. This file is the source of truth for translation keys:
 * every other locale must provide the same keys (enforced by the Locale type).
 */
import aiMode from "./he.aiMode";
import calendar from "./he.calendar";
import desk from "./he.desk";
import errors from "./he.errors";
import exams from "./he.exams";
import forms from "./he.forms";
import home from "./he.home";
import lectureAnalysis from "./he.lectureAnalysis";
import lectures from "./he.lectures";
import practice from "./he.practice";
import shell from "./he.shell";
import status from "./he.status";
import tasks from "./he.tasks";
import zoomImport from "./he.zoomImport";

const he = {
  app: { name: "KitzurHub", brandPrefix: "Kitzur", brandSuffix: "Hub" },
  theme: {
    toLight: "מצב בהיר",
    toDark: "מצב כהה",
  },
  common: {
    retry: "נסו שוב",
    loading: "בטעינה...",
    save: "שמירה",
    cancel: "ביטול",
    undo: "ביטול הפעולה",
    create: "יצירה",
    edit: "עריכה",
    delete: "מחיקה",
  },
  courses: {
    new: "קורס חדש",
    edit: "עריכת קורס",
    created: "הקורס נוצר.",
    saved: "הקורס נשמר.",
    deleted: "הקורס נמחק.",
    deleteTitle: "מחיקת קורס",
    settingsLabel: "פעולות לקורס {{name}}",
    deleteConfirm: 'למחוק את "{{name}}"? הפעולה תמחק לצמיתות את הקורס ואת התוכן שלו:',
    fields: {
      name: "שם הקורס",
      code: "קוד קורס",
      semester: "סמסטר",
      semesterExample: "לדוגמה: סמסטר א' 2027",
      examDate: "תאריך מבחן",
    },
  },
  nav: {
    label: "הקורס",
    desk: "ראשי",
    lectures: "הרצאות",
    addLecture: "הוספת הרצאה",
    importZoom: "ייבוא מ-Zoom",
    switchCourse: "החלפת קורס",
    myCourses: "הקורסים שלי",
    menu: "תפריט הקורס",
    newCourse: "קורס חדש",
    backToCourse: "חזרה לקורס",
    breadcrumb: "נתיב ניווט",
    collapse: "כיווץ התפריט",
    expand: "הרחבת התפריט",
    sections: {
      ask: "יש לי שאלה",
      practice: "תרגול",
      exams: "הכנה למבחן",
      tasks: "המשימות שלי",
      materials: "חומרי הקורס",
    },
  },
  desk,
  materials: {
    dropTitle: "גררו לכאן סילבוס או מבחני עבר",
    dropHint: "קבצים נתמכים: \u2066{{formats}}\u2069. אין תמיכה ב-PDF סרוק.",
    heldFiles_one: "קובץ אחד מוכן להעלאה",
    heldFiles_two: "שני קבצים מוכנים להעלאה",
    heldFiles_other: "{{count}} קבצים מוכנים להעלאה",
    heldFilesLabel: "קבצים שמוכנים להעלאה",
    stepKind: "מה העליתם?",
    stepDate: "מתי היה המבחן? (לא חובה)",
    upload: "העלאה",
    extracted_one: "חולץ תו אחד",
    extracted_two: "חולצו שני תווים",
    extracted_other: "חולצו {{count}} תווים",
    extractedFromPages: "{{extracted}} {{pages}}",
    empty: "עוד אין חומרי קורס. העלו סילבוס ומבחני עבר ונוכל לעבוד איתם.",
    listLabel: "חומרי הקורס שהועלו",
    kind: "סוג",
    kinds: {
      syllabus: "סילבוס",
      past_exam: "מבחן עבר",
    },
    pages_one: "עמוד אחד",
    pages_two: "שני עמודים",
    pages_other: "{{count}} עמודים",
    textFile: "קובץ טקסט",
    chars_one: "תו אחד",
    chars_two: "שני תווים",
    chars_other: "{{count}} תווים",
    preview: "הטקסט שחולץ",
    deleted: "הקובץ נמחק.",
    deleteTitle: "מחיקת קובץ",
    deleteConfirm: 'למחוק את "{{name}}"?',
  },
  practice,
  exams,
  lectureAnalysis,
  ask: {
    question: "השאלה שלכם",
    placeholder: "למשל: מה ההבדל בין PATCH ל-PUT?",
    scope: "איפה לחפש",
    allLectures: "כל ההרצאות",
    submit: "שליחה",
    busy: "השאלה הקודמת עוד בטיפול. התשובה תופיע כאן.",
    recent: "שאלות אחרונות",
    empty: "עוד לא נשאלו שאלות בקורס. כתבו שאלה ונחפש תשובה בתמלולי ההרצאות.",
    scopedTo: "בהרצאה: {{title}}",
    allScope: "בכל ההרצאות",
    unknownScope: "בהרצאה אחת",
    failed: "לא הצלחנו לענות על השאלה. נסו שוב.",
    unsupported: "לא הוזכר בהרצאות",
    generalLabel: "תשובה כללית של מודל AI, לא מתוך ההרצאות ובלי מקורות.",
    sources: "מקורות מההרצאות",
    playAt: "לקטע בתמלול",
    progress: {
      title: "מחפשים תשובה",
      validatorRetry: "בדיקת הציטוטים נכשלה, מנסים שוב (ניסיון {{retry}})...",
    },
  },
  jobs: {
    progress: {
      attempt: "ניסיון {{attempt}}",
      retryNote: "הניסיון הקודם נכשל, מתחילים מחדש.",
      queued: "בתור (מקום {{position}})...",
      attemptStarted: "מתחילים...",
      segments: "נמצאו קטעים: {{segments}} · הרצאות: {{lectures}}",
      noSegments: "לא נמצאו קטעים תואמים בהרצאות",
      request: {
        lecture: "שולחים שאלה למודל עם הקטעים שנמצאו...",
        general: "שולחים שאלה כללית למודל (ללא קטעים מההרצאות)...",
        template: "שולחים את מבחני העבר למודל...",
        exam_question: "שולחים למודל בקשה לכתוב שאלה...",
        exam_solve: "שולחים למודל את השאלה לפתרון...",
        lecture_radar: "שולחים למודל רמזים אפשריים למבחן...",
        lecture_summary: "שולחים חלק מתמלול ההרצאה לסיכום...",
        lecture_summary_overview: "כותבים סקירה ומילון מונחים לסיכום...",
        lecture_cards: "שולחים את ההרצאה ליצירת כרטיסיות תרגול...",
        lecture_tasks: "שולחים מקטעים לחילוץ משימות והגשות...",
      },
      chars: "התקבלו {{count}} תווים...",
      validatorRetry: "התשובה לא עברה בדיקה, מנסים שוב (ניסיון {{retry}})...",
      retryScheduled: "תקלה זמנית, ננסה שוב עוד רגע...",
      leaseExpired: "העיבוד נתקע, מחזירים אותו לתור...",
      materialsLoaded_one: "נקרא מבחן עבר אחד...",
      materialsLoaded_two: "נקראו שני מבחני עבר, מהחדש לישן...",
      materialsLoaded_other: "נקראו {{count}} מבחני עבר, מהחדש לישן...",
      examPlanBuilt_one: "תוכנן מבחן של שאלה אחת",
      examPlanBuilt_two: "תוכנן מבחן של שתי שאלות",
      examPlanBuilt_other: "תוכנן מבחן של {{count}} שאלות",
      questionStarted: "כותבים שאלה {{index}} מתוך {{total}}...",
      questionRetried: "שאלה {{index}} לא עברה בדיקה, כותבים אותה מחדש...",
      questionVerified: "שאלה {{index}} מתוך {{total}} נבדקה ואושרה",
      questionDropped: "שאלה {{index}} הושמטה מהמבחן",
      radarScanned: "קטעים שנסרקו: {{segments}} · רמזים אפשריים: {{candidates}}",
      radarClassified: "רמזים אפשריים שנבדקו: {{candidates}} · רמזים למבחן: {{hits}}",
      summaryPlanBuilt: "ההרצאה פוצלה לסיכום. חלקים: {{chunks}} · מקטעים: {{segments}}",
      chunkStarted: "מסכמים את חלק {{index}} מתוך {{total}}...",
      chunkSummarized: "סוכם חלק {{index}} מתוך {{total}}",
      summaryWritten: "הסיכום מוכן. נושאים: {{sections}} · מונחים: {{terms}}",
      cardsWritten_one: "נכתבה כרטיסיית תרגול אחת",
      cardsWritten_two: "נכתבו שתי כרטיסיות תרגול",
      cardsWritten_other: "נכתבו {{count}} כרטיסיות תרגול",
      tasksExtracted: "משימות שנמצאו: {{tasks}} · מקטעים רלוונטיים: {{candidates}}",
    },
  },
  upload: {
    choose: "בחירת קבצים",
    waiting: "בהמתנה...",
    open: "פתיחה",
    clear: "ניקוי הרשימה",
  },
  lectures,
  tasks,
  deadline: {
    today: "היום",
    tomorrow: "מחר",
    inDays_one: "בעוד יום",
    inDays_two: "בעוד יומיים",
    inDays_other: "בעוד {{count}} ימים",
    overdue_one: "באיחור של יום",
    overdue_two: "באיחור של יומיים",
    overdue_other: "באיחור של {{count}} ימים",
  },
  shell,
  status,
  zoomImport,
  calendar,
  home,
  aiMode,
  forms,
  notFound: {
    title: "העמוד לא נמצא",
    back: "חזרה לדף הבית",
  },
  errors,
  validation: {
    missing: "שדה חובה.",
    string_too_short: "קצר מדי.",
    string_too_long: "ארוך מדי (עד {{max_length}} תווים).",
    greater_than_equal: "הערך צריך להיות לפחות {{ge}}.",
    less_than_equal: "הערך צריך להיות {{le}} לכל היותר.",
    extra_forbidden: "שדה לא מוכר.",
    date_from_datetime_parsing: "תאריך לא תקין.",
    datetime_from_date_parsing: "תאריך ושעה לא תקינים.",
    enum: "ערך לא תקין.",
    fallback: "ערך לא תקין.",
  },
} as const;

/** Same tree as T with every leaf widened to string. */
type DeepStrings<T> = { [K in keyof T]: T[K] extends string ? string : DeepStrings<T[K]> };

/** Shape every other locale file must match. */
export type Locale = DeepStrings<typeof he>;

export default he;
