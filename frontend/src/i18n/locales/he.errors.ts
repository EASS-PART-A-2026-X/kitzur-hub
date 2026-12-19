/**
 * Hebrew error messages shown when an API call or link import fails, kept apart so `he.ts` stays small.
 */
const errors = {
  validation: "חלק מהשדות לא תקינים.",
  unprocessable: "לא הצלחנו לקרוא את התוכן. בדקו שזה הקובץ הנכון ובפורמט הנכון.",
  not_found: "הפריט לא נמצא. ייתכן שנמחק.",
  conflict: "הפריט כבר קיים.",
  too_large: "הקובץ גדול מדי.",
  unsupported: "סוג הקובץ אינו נתמך.",
  server: "משהו השתבש בשרת. נסו שוב בעוד רגע.",
  unreachable: "אין חיבור לשרת. בדקו שהוא פועל ונסו שוב.",
  unknown_outcome: "החיבור נותק לפני שהתקבלה תשובה. ייתכן שהשינוי נשמר, רעננו כדי לבדוק.",
  rate_limited: "יש עומס כרגע. חכו כמה שניות ונסו שוב.",
  throttle: {
    ai_calls:
      "הגעתם למגבלת השימוש השעתית ב-AI (עד {{limit}} בקשות בשעה). נסו שוב בעוד כ-{{minutes}} דקות.",
    lecture_summaries:
      "הגעתם למגבלת סיכומי ההרצאות השעתית (עד {{limit}} סיכומים בשעה). נסו שוב בעוד כ-{{minutes}} דקות.",
  },
  service_unavailable: "שירות ה-AI לא זמין כרגע. נסו שוב מאוחר יותר.",
  link: {
    invalid_link: "זה לא קישור לסרטון YouTube. הדביקו קישור לסרטון אחד.",
    video_unavailable: "הסרטון פרטי, הוסר או מוגבל, ואי אפשר לקרוא אותו.",
    no_captions: "לסרטון אין כתוביות, ולכן אין ממה לייבא תמלול.",
    blocked: "YouTube חסם את הבקשה מהשרת. נסו שוב כשהאפליקציה רצה על המחשב שלכם.",
    fetch_failed: "לא הצלחנו להתחבר ל-YouTube. נסו שוב בעוד רגע.",
  },
} as const;

export default errors;
