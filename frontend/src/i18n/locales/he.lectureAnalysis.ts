/**
 * Hebrew strings of a lecture's analysis: the Summary & Radar tab, the Analyze button, its live
 * progress and the re-run confirmation, kept apart so `he.ts` stays small.
 */
const lectureAnalysis = {
  tabs: {
    analysis: "סיכום ורדאר",
    transcript: "תמלול",
  },
  tabsLabel: "תצוגת ההרצאה",
  analyze: "נתח הרצאה",
  reanalyze: "ניתוח מחדש",
  ctaTitle: "ההרצאה עוד לא נותחה",
  ctaBody: "הניתוח כותב סיכום לפי ציר הזמן, מסמן מה המרצה רמז שיהיה במבחן ויוצר כרטיסיות תרגול.",
  busy: "ההרצאה כבר בניתוח. התוצאות יופיעו כאן כשהוא יסתיים.",
  progressTitle: "מנתחים את ההרצאה",
  failed: "ניתוח ההרצאה נכשל. אפשר לנסות שוב.",
  rerunTitle: "ניתוח מחדש של ההרצאה",
  rerunConfirm:
    "הסיכום, רדאר המבחן וכרטיסיות התרגול שנוצרו ועוד לא תורגלו יוחלפו בתוצאות חדשות. כרטיסיות שכתבתם בעצמכם וכרטיסיות שכבר תרגלתם יישארו כפי שהן.",
  cards_one: "נוצרה כרטיסיית תרגול אחת להרצאה זו",
  cards_two: "נוצרו שתי כרטיסיות תרגול להרצאה זו",
  cards_other: "נוצרו {{count}} כרטיסיות תרגול להרצאה זו",
  summary: "סיכום ההרצאה",
  timeline: "ציר הזמן",
  radar: "זה יהיה במבחן",
  radarEmpty: "בהרצאה הזו לא נמצאו רמזים למבחן.",
  signals: {
    explicit_exam: "נאמר שיופיע במבחן",
    emphasis: "הודגש במיוחד",
    common_trap: "טעות נפוצה",
    student_qa: "שאלה מהכיתה",
  },
  jump: "▶ {{time}}",
  jumpLabel: "מעבר לתמלול בדקה {{time}}",
} as const;

export default lectureAnalysis;
