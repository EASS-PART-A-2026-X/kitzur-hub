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
  analyze: "ניתוח ההרצאה",
  reanalyze: "ניתוח מחדש",
  ctaTitle: "ההרצאה עוד לא נותחה",
  ctaBody:
    "הניתוח כותב סיכום לפי ציר הזמן, מסמן רמזים של המרצה למבחן, יוצר כרטיסיות תרגול ומוציא משימות.",
  busy: "ההרצאה כבר בניתוח. התוצאות יופיעו כאן בסיום.",
  progressTitle: "מנתחים את ההרצאה",
  failed: "ניתוח ההרצאה נכשל. אפשר לנסות שוב.",
  rerunTitle: "ניתוח מחדש של ההרצאה",
  rerunConfirm:
    "הסיכום, הרדאר, כרטיסיות שעוד לא תרגלתם ומשימות שעוד לא התחלתם יוחלפו בתוצאות חדשות. מה שכבר עבדתם עליו יישאר כמו שהוא.",
  cards_one: "נוצרה כרטיסיית תרגול אחת להרצאה",
  cards_two: "נוצרו שתי כרטיסיות תרגול להרצאה",
  cards_other: "נוצרו {{count}} כרטיסיות תרגול להרצאה",
  summary: "סיכום ההרצאה",
  timeline: "ציר הזמן",
  radar: "זה יהיה במבחן",
  radarEmpty: "בהרצאה הזו לא נמצאו רמזים למבחן.",
  tasksTitle: "משימות שזוהו בהרצאה",
  tasksAllLink: "כל המשימות",
  taskDismiss: "הסרה",
  taskDismissLabel: "הסרת המשימה {{title}}",
  taskDismissed: "המשימה הוסרה מרשימת המשימות.",
  loader: {
    stepsLabel: "שלבי ניתוח ההרצאה",
    queued: "בתור (מקום {{position}})",
    retrying: "תקלה זמנית, מנסים שוב...",
    chunksHeading: "התקדמות חלקי ההרצאה ({{done}} מתוך {{total}})",
    chunkRatio: "{{done}} / {{total}}",
    chunkLabel: "חלק {{index}}",
    chunkDone: "הושלם",
    chunkWaiting: "בהמתנה",
    charsCount: "{{count}} תווים",
    charsShort: "תווים",
    merging: "מאחדים את {{total}} החלקים לסיכום אחד...",
    stages: {
      radar: "רדאר מבחנים",
      summary: "קריאה וסיכום",
      cards: "כרטיסיות תרגול",
      tasks: "חילוץ משימות",
    },
    stageActive: {
      radar: "מחפשים בתמלול רמזים למבחן...",
      summary: "קוראים ומסכמים את חלקי ההרצאה...",
      cards: "כותבים כרטיסיות תרגול אמריקאיות...",
      tasks: "מחפשים משימות והגשות שהמרצה הזכיר...",
    },
    stageFacts: {
      radarHits_zero: "לא נמצאו רמזים",
      radarHits_one: "רמז אחד למבחן",
      radarHits_other: "{{count}} רמזים למבחן",
      summaryDone: "הסיכום מוכן",
      cardsDone: "כרטיסיות מוכנות",
      tasksFound_zero: "לא נמצאו משימות",
      tasksFound_one: "משימה אחת נוספה",
      tasksFound_other: "{{count}} משימות נוספו",
      segmentsCount: "{{count}} קטעים",
    },
    panel: {
      radar: {
        title: "מחפשים רמזים למבחן",
        body: "מחפשים מה המרצה הדגיש, חזר עליו או אמר שיופיע במבחן.",
        bodySegments: "עוברים על {{segments}} קטעים ומחפשים מה המרצה הדגיש או אמר שיופיע במבחן.",
      },
      summary: {
        title: "קוראים ומסכמים את ההרצאה",
        body: "כותבים סיכום מסודר לפי ציר הזמן של ההרצאה.",
      },
      merge: {
        title: "כותבים את הסיכום הסופי",
        body: "כל {{total}} החלקים סוכמו. עכשיו מחברים אותם לסיכום אחד.",
        vessel: "סיכום סופי",
        chunksDone: "חלקים שסוכמו",
      },
      cards: {
        title: "יוצרים כרטיסיות תרגול",
        body: "הופכים את עיקרי ההרצאה לשאלות אמריקאיות, כדי שתוכלו לתרגל כבר עכשיו.",
      },
      tasks: {
        title: "מחפשים משימות בהרצאה",
        body: "מחפשים תרגילים, הגשות ומועדים שהמרצה הזכיר.",
      },
    },
  },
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
