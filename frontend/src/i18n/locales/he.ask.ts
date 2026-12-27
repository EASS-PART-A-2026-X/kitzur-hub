/**
 * Hebrew strings of the Ask workspace ("I have a question"), kept apart so `he.ts` stays small.
 */
const ask = {
  question: "השאלה שלכם",
  placeholder: "למשל: מה ההבדל בין PATCH ל-PUT?",
  scope: "איפה לחפש",
  allLectures: "כל ההרצאות",
  submit: "שליחה",
  busy: "מחפשים תשובה לשאלה שלכם. אפשר לשאול שוב כשהתשובה תהיה מוכנה.",
  conflict: "שאלה קודמת בקורס עוד בטיפול. אפשר לשאול שוב כשהתשובה עליה תהיה מוכנה.",
  ready: "התשובה מוכנה.",
  noLectures:
    "עדיין אין הרצאות בקורס, אז אין איפה לחפש תשובה. הוסיפו הרצאה ראשונה, או שאלו עכשיו וקבלו תשובה כללית של מודל AI.",
  recent: "שאלות אחרונות",
  more: "הצגת שאלות נוספות",
  empty: "עוד לא נשאלו שאלות בקורס. כתבו שאלה ונחפש תשובה בתמלולי ההרצאות.",
  emptyLecture: "עוד לא נשאלו שאלות על ההרצאה הזו. כתבו שאלה ונחפש תשובה בתמלול שלה.",
  emptyCourse: "עוד לא נשאלו שאלות בקורס.",
  scopedTo: "בהרצאה: {{title}}",
  allScope: "בכל ההרצאות",
  unknownScope: "בהרצאה אחת",
  failed: "לא הצלחנו לענות על השאלה.",
  unsupported: "לא הוזכר בהרצאות",
  nothingToSearch: "לא היו הרצאות לחפש בהן",
  generalLabel: "תשובה כללית של מודל AI, לא מתוך ההרצאות ובלי מקורות.",
  sources: "מקורות מההרצאות",
  playAt: "לקטע בתמלול",
  progress: {
    title: "מחפשים תשובה",
    validatorRetry: "בדיקת הציטוטים נכשלה, מנסים שוב (ניסיון {{retry}})...",
  },
} as const;

export default ask;
